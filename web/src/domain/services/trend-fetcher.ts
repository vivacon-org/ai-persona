import { PostStatus, type Post, type Snapshot, type Source, type SourceKind } from "../model";
import { quietLog, type Log } from "../ports";
import type { Clock, FetchedPost, PostRepo, SourceRepo, SourceStatsRepo, TrendFeed } from "../ports";
import { DAY, HOUR } from "./shared";

export interface TrendOptions {
  pageSize: Record<SourceKind, number>; // posts per request; hashtags are slow at Meta, so they come in small pages
  everyHours: Record<SourceKind, number>; // how often the timer fetches each kind
  accountPriority: number; // account posts rank this many times higher
}

/** The Refresh button skips sources read less than this long ago. */
export const REFRESH_GAP = 15 * 60_000;

export const DEFAULT_TREND_OPTIONS: TrendOptions = {
  pageSize: { account: 12, hashtag: 8 },
  everyHours: { account: 1, hashtag: 3 },
  accountPriority: 2,
};
const FETCH_PARALLEL = 4;

export interface FetchProgress {
  done: number;
  total: number;
}

export interface FetchSummary {
  sources: number;
  posts: number;
  newPosts: number;
  errors: { source: string; error: string }[];
  pruned: number;
}

/** Reads posts from Meta: which sources are due, paging, saving posts and their counts over time. */
export class TrendFetcher {
  constructor(
    private sources: SourceRepo,
    private posts: PostRepo,
    private feed: TrendFeed,
    private clock: Clock,
    private opts: TrendOptions = DEFAULT_TREND_OPTIONS,
    private stats: SourceStatsRepo | null = null,
  ) {}

  /** Active sources whose last fetch is older than the interval of their kind (accounts more often than hashtags). */
  async dueSourceIds(now = this.clock.now()) {
    return (await this.sources.list())
      // 10 minutes early: the fetch itself takes a little time, so an hourly cron would otherwise skip every second hour.
      // everyHours 0 = automatic fetching off for that kind (Refresh still works).
      .filter((s) => s.active && this.opts.everyHours[s.kind] > 0 && (s.lastFetchedAt === null || now - s.lastFetchedAt >= this.opts.everyHours[s.kind] * HOUR - 10 * 60_000))
      .map((s) => s.id);
  }

  private page(source: Source, after: string | null, size = this.opts.pageSize[source.kind]) {
    return source.kind === "account" ? this.feed.account(source.name, size, after) : this.feed.hashtag(source.name, size, after);
  }

  private moreTurn = 0;

  /**
   * The next page from Meta. With a source: that source. Without: a few sources that have more, taking turns,
   * so each "load more" stays quick (a few seconds).
   */
  async loadMore(sourceId?: string): Promise<{ newPosts: number; hasMore: boolean }> {
    const kind = sourceId?.startsWith("kind:") ? sourceId.slice(5) : null; // "All accounts" / "All hashtags"
    const fits = (s: Source) => !sourceId || (kind ? s.kind === kind : s.id === sourceId);
    const all = (await this.sources.list()).filter((s) => s.active && s.nextCursor && (!kind || s.kind === kind));
    let pick: Source[];
    if (sourceId && !kind) pick = all.filter((s) => s.id === sourceId);
    else {
      const start = this.moreTurn % Math.max(1, all.length);
      pick = [...all.slice(start), ...all.slice(0, start)].slice(0, FETCH_PARALLEL);
      this.moreTurn += pick.length;
    }
    const results = await Promise.all(pick.map((s) => this.fetchSource(s.id, true)));
    const left = (await this.sources.list()).filter((s) => s.active && s.nextCursor && fits(s));
    return { newPosts: results.reduce((n, r) => n + r.newPosts, 0), hasMore: left.length > 0 };
  }

  /** Asks Meta again for one post, to get fresh image links (Instagram links expire after some days). */
  async refreshPost(postId: string): Promise<Post | null> {
    const post = await this.posts.find(postId);
    const source = post ? await this.sources.find(post.sourceId) : null;
    if (!post || !source) return null;
    const f = (await this.page(source, null, 50)).posts.find((x) => x.id === postId);
    if (!f) return null;
    await this.trackMany([f], source.id);
    return this.posts.find(postId);
  }

  /** Fetches every active source once. A failing source does not stop the others. */
  /** Fetches every active source, or only the given ones (the timer passes the sources that are due). */
  async fetchAll(log: Log = quietLog, progress?: (p: FetchProgress) => void, only?: string[]): Promise<FetchSummary> {
    const summary: FetchSummary = { sources: 0, posts: 0, newPosts: 0, errors: [], pruned: 0 };
    const active = (await this.sources.list()).filter((s) => s.active && (!only || only.includes(s.id)));
    // A few sources at a time: one hashtag takes 7-15 s at Meta, so one by one is slow.
    let next = 0;
    let done = 0;
    progress?.({ done, total: active.length });
    const worker = async () => {
      while (next < active.length) {
        const source = active[next++];
        log.info(`Fetching ${source.kind === "account" ? "@" : "#"}${source.name}`);
        const r = await this.fetchSource(source.id);
        summary.sources++;
        summary.posts += r.posts;
        summary.newPosts += r.newPosts;
        if (r.error) summary.errors.push({ source: source.id, error: r.error });
        progress?.({ done: ++done, total: active.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(FETCH_PARALLEL, active.length) }, worker));
    summary.pruned = await this.prune();
    return summary;
  }

  /**
   * One source: the first page, or with more=true the next page after the saved bookmark.
   * On Cloudflare each source is one queue message, to stay inside per-request limits.
   */
  async fetchSource(id: string, more = false): Promise<{ posts: number; newPosts: number; error: string | null }> {
    const source = await this.sources.find(id);
    if (!source || !source.active || (more && !source.nextCursor)) return { posts: 0, newPosts: 0, error: null };
    let posts = 0;
    let newPosts = 0;
    try {
      const page = await this.page(source, more ? source.nextCursor : null);
      const followers = (page as { followers?: number | null }).followers;
      if (!more && this.stats && typeof followers === "number") await this.stats.add(source.id, this.clock.now(), followers);
      const recent = page.posts.filter((f) => f.postedAt >= this.clock.now() - 30 * DAY);
      posts = recent.length;
      newPosts = await this.trackMany(recent, source.id);
      await this.sources.save({ ...source, lastFetchedAt: more ? source.lastFetchedAt : this.clock.now(), lastError: null, nextCursor: page.next });
      return { posts, newPosts, error: null };
    } catch (e) {
      const error = (e as Error).message;
      await this.sources.save({ ...source, lastFetchedAt: more ? source.lastFetchedAt : this.clock.now(), lastError: error });
      return { posts, newPosts, error };
    }
  }

  /**
   * Empties the Trends tab before a new fetch. Picked posts stay (Candidates need them); skipped posts stay
   * so they do not come back. Growth history of the removed posts is lost, so ranking starts again from likes / age.
   */
  async clear() {
    const removed = await this.posts.clearNew();
    await this.sources.clearCursors();
    return { removed };
  }

  /**
   * Which sources a fetch should read. "due": the timer; "refresh": the Refresh button (skips sources read in the
   * last 15 minutes, they would only spend Meta calls); "all": Start fresh. metaBusy (Meta usage 75%+): accounts only,
   * because hashtag reads are the heavy calls.
   */
  async fetchPlan(mode: "due" | "refresh" | "all", metaBusy = false): Promise<string[]> {
    const now = this.clock.now();
    const list = (await this.sources.list()).filter((s) => s.active && (!metaBusy || s.kind === "account"));
    if (mode === "all") return list.map((s) => s.id);
    if (mode === "due") {
      const due = new Set(await this.dueSourceIds(now));
      return list.filter((s) => due.has(s.id)).map((s) => s.id);
    }
    return list.filter((s) => s.lastFetchedAt === null || now - s.lastFetchedAt >= REFRESH_GAP).map((s) => s.id);
  }

  async activeSourceIds() {
    return (await this.sources.list()).filter((s) => s.active).map((s) => s.id);
  }

  prune() {
    return this.posts.prune(this.clock.now() - 30 * DAY);
  }

  /** Batch-saves posts (keeping existing status) and snapshots for a fetched page. Returns count of new posts. */
  private async trackMany(fetched: FetchedPost[], source: string): Promise<number> {
    if (!fetched.length) return 0;
    const now = this.clock.now();
    const existingById = await this.posts.findMany(fetched.map((f) => f.id));
    let newCount = 0;
    const toSave: Post[] = [];
    const snaps: Snapshot[] = [];
    for (const f of fetched) {
      const existing = existingById.get(f.id);
      if (!existing) newCount++;
      toSave.push({
        ...f,
        sourceId: existing?.sourceId ?? source,
        firstSeenAt: existing?.firstSeenAt ?? now,
        lastSeenAt: now,
        status: existing?.status ?? PostStatus.NEW,
        // Keep known media when Meta leaves a URL out this time.
        media: f.media.length ? f.media : existing?.media ?? [],
      });
      snaps.push({ postId: f.id, at: now, likes: f.likes, comments: f.comments ?? 0 });
    }
    await this.posts.saveMany(toSave);
    await this.posts.addSnapshots(snaps);
    return newCount;
  }
}
