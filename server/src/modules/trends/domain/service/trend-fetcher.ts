import { PostStatus } from "@/modules/trends/domain/valueobject/post-status";
import type { Post } from "@/modules/trends/domain/entity/post";
import type { Source } from "@/modules/trends/domain/entity/source";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import { DAY, HOUR, type Clock } from "@/modules/shared/domain/port/clock";
import type { FetchedPost } from "@/modules/trends/domain/valueobject/fetched-post";
import type { TrendFeed } from "@/modules/trends/domain/port/trend-feed";
import type { PostRepo } from "@/modules/trends/domain/port/post-repo";
import type { SourceRepo } from "@/modules/trends/domain/port/source-repo";
import type { SourceStatsRepo } from "@/modules/trends/domain/port/source-stats-repo";
import type { FetchProgress } from "@/modules/trends/domain/valueobject/fetch-progress";
import type { FetchSummary } from "@/modules/trends/domain/valueobject/fetch-summary";
import { DEFAULT_TREND_OPTIONS, type TrendOptions } from "@/modules/trends/domain/valueobject/trend-options";
import type { FeedPage } from "@/modules/trends/index";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** The Refresh button skips sources read less than this long ago. */
const REFRESH_GAP: number = 15 * 60_000;
const FETCH_PARALLEL = 4;
/** Keep unpicked trend posts long enough for the 90-day filter in Trends. */
const TREND_RETENTION_DAYS = 90;

/** Reads posts from the trend provider: which sources are due, paging, saving posts and their counts over time. */
export type TrendFetcherDeps = {
  sourceRepo: SourceRepo;
  postRepo: PostRepo;
  trendFeed: TrendFeed;
  clock: Clock;
  /** Defaults to DEFAULT_TREND_OPTIONS. */
  opts?: TrendOptions;
  /** Follower growth is not recorded without one. */
  sourceStatsRepo?: SourceStatsRepo | null;
};

export class TrendFetcher {
  private readonly sourceRepo: SourceRepo;
  private readonly postRepo: PostRepo;
  private readonly trendFeed: TrendFeed;
  private readonly clock: Clock;
  private readonly opts: TrendOptions;
  private readonly sourceStatsRepo: SourceStatsRepo | null;

  constructor(deps: TrendFetcherDeps) {
    this.sourceRepo = deps.sourceRepo;
    this.postRepo = deps.postRepo;
    this.trendFeed = deps.trendFeed;
    this.clock = deps.clock;
    this.opts = deps.opts ?? DEFAULT_TREND_OPTIONS;
    this.sourceStatsRepo = deps.sourceStatsRepo ?? null;
  }

  /** Active sources whose last fetch is older than the interval of their kind (accounts more often than hashtags). */
  async dueSourceIds(now = this.clock.now()): Promise<string[]> {
    return (
      (await this.sourceRepo.list())
        // 10 minutes early: the fetch itself takes a little time, so an hourly cron would otherwise skip every second hour.
        // everyHours 0 = automatic fetching off for that kind (Refresh still works).
        .filter(
          (source) =>
            source.active &&
            this.opts.everyHours[source.kind] > 0 &&
            (source.lastFetchedAt === null ||
              now - source.lastFetchedAt >= this.opts.everyHours[source.kind] * HOUR - 10 * 60_000),
        )
        .map((source) => source.id)
    );
  }

  private page(source: Source, after: string | null, size = this.opts.pageSize[source.kind]) {
    return source.kind === "account"
      ? this.trendFeed.account(source.name, size, after)
      : this.trendFeed.hashtag(source.name, size, after);
  }

  private moreTurn: number = 0;

  /**
   * The next page from the provider. With source filter(s): those sources. Without: a few sources that have more,
   * taking turns, so each "load more" stays quick (a few seconds).
   */
  async loadMore(sourceFilter?: string | readonly string[]): Promise<{ newPosts: number; hasMore: boolean }> {
    const filters: string[] = (typeof sourceFilter === "string" ? [sourceFilter] : [...(sourceFilter ?? [])]).filter(
      Boolean,
    );
    const selected: Set<string> = new Set(filters);
    const fits: (source: Source) => boolean = (source: Source) =>
      !selected.size || selected.has(source.id) || selected.has(`kind:${source.kind}`);
    const all: Source[] = (await this.sourceRepo.list()).filter(
      (source) => source.active && source.nextCursor && fits(source),
    );
    const start: number = this.moreTurn % Math.max(1, all.length);
    const pick: Source[] = [...all.slice(start), ...all.slice(0, start)].slice(0, FETCH_PARALLEL);
    this.moreTurn += pick.length;
    const results: { posts: number; newPosts: number; error: string | null }[] = await Promise.all(
      pick.map((source) => this.fetchSource(source.id, true)),
    );
    const left: Source[] = (await this.sourceRepo.list()).filter(
      (source) => source.active && source.nextCursor && fits(source),
    );
    return { newPosts: results.reduce((total, result) => total + result.newPosts, 0), hasMore: left.length > 0 };
  }

  /** Asks again for one post, to get fresh image links (Instagram links expire after some days). */
  async refreshPost(postId: string): Promise<Post | null> {
    const post: Post | null = await this.postRepo.find(postId);
    const source: Source | null = post ? await this.sourceRepo.find(post.sourceId) : null;
    if (!post || !source) return null;
    const fetched: FetchedPost | undefined = (await this.page(source, null, 50)).posts.find(
      (item) => item.id === postId,
    );
    if (!fetched) return null;
    await this.recordFetchedPage([fetched], source.id, this.clock.now());
    return this.postRepo.find(postId);
  }

  /** Fetches every active source once. A failing source does not stop the others. */
  /** Fetches every active source, or only the given ones (the timer passes the sources that are due). */
  async fetchAll(
    log: Log = quietLog,
    progress?: (progress: FetchProgress) => void,
    only?: string[],
  ): Promise<FetchSummary> {
    const summary: FetchSummary = { sources: 0, posts: 0, newPosts: 0, errors: [], pruned: 0 };
    const active: Source[] = (await this.sourceRepo.list()).filter(
      (source) => source.active && (!only || only.includes(source.id)),
    );
    // A few sources at a time: one hashtag takes 7-15 s, so one by one is slow.
    let next: number = 0;
    let done: number = 0;
    progress?.({ done, total: active.length });
    const worker: () => Promise<void> = async () => {
      while (next < active.length) {
        const source: Source | undefined = active[next++];
        if (!source) break;
        log.info(`Fetching ${source.kind === "account" ? "@" : "#"}${source.name}`);
        const result: { posts: number; newPosts: number; error: string | null } = await this.fetchSource(source.id);
        summary.sources++;
        summary.posts += result.posts;
        summary.newPosts += result.newPosts;
        if (result.error) summary.errors.push({ source: source.id, error: result.error });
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
    const source: Source | null = await this.sourceRepo.find(id);
    if (!source || !source.active || (more && !source.nextCursor)) return { posts: 0, newPosts: 0, error: null };
    let posts: number = 0;
    let newPosts: number = 0;
    try {
      const page: FeedPage = await this.page(source, more ? source.nextCursor : null);
      const followers: number | null | undefined = (page as { followers?: number | null }).followers;
      if (!more && this.sourceStatsRepo && typeof followers === "number")
        await this.sourceStatsRepo.add(source.id, this.clock.now(), followers);
      const fetchedAt: number = this.clock.now();
      const recentPosts: FetchedPost[] = page.posts.filter(
        (post) => post.postedAt >= fetchedAt - TREND_RETENTION_DAYS * DAY,
      );
      posts = recentPosts.length;
      newPosts = await this.recordFetchedPage(recentPosts, source.id, fetchedAt);
      await this.sourceRepo.save({
        ...source,
        lastFetchedAt: more ? source.lastFetchedAt : this.clock.now(),
        lastError: null,
        nextCursor: page.next,
      });
      return { posts, newPosts, error: null };
    } catch (err) {
      const error: string = errorMessage(err);
      await this.sourceRepo.save({
        ...source,
        lastFetchedAt: more ? source.lastFetchedAt : this.clock.now(),
        lastError: error,
      });
      return { posts, newPosts, error };
    }
  }

  /**
   * Empties the Trends tab before a new fetch. Picked posts stay (Candidates need them); skipped posts stay
   * so they do not come back. Growth history of the removed posts is lost, so ranking starts again from likes / age.
   */
  async clear(): Promise<{ removed: number }> {
    const removed: number = await this.postRepo.clearNew();
    await this.sourceRepo.clearCursors();
    return { removed };
  }

  /**
   * Which sources a fetch should read. "due": the timer; "refresh": the Refresh button (skips sources read in the
   * last 15 minutes, they would only spend calls); "all": Start fresh. While the provider is busy: accounts only.
   * Without a connected provider the timer plans nothing, and a button says what to do.
   */
  async fetchPlan(mode: "due" | "refresh" | "all", log: Log = quietLog): Promise<string[]> {
    if (!(await this.trendFeed.ready())) {
      if (mode === "due") return [];
      throw new DomainError("Connect a service that can read trends in Settings → Connections first.", "unavailable");
    }
    const busy: boolean = await this.trendFeed.busy();
    if (busy) log.warn("The trend provider is close to its limit: this round reads accounts only");
    const now: number = this.clock.now();
    const list: Source[] = (await this.sourceRepo.list()).filter(
      (source) => source.active && (!busy || source.kind === "account"),
    );
    if (mode === "all") return list.map((source) => source.id);
    if (mode === "due") {
      const due: Set<string> = new Set(await this.dueSourceIds(now));
      return list.filter((source) => due.has(source.id)).map((source) => source.id);
    }
    return list
      .filter((source) => source.lastFetchedAt === null || now - source.lastFetchedAt >= REFRESH_GAP)
      .map((source) => source.id);
  }

  async activeSourceIds(): Promise<string[]> {
    return (await this.sourceRepo.list()).filter((source) => source.active).map((source) => source.id);
  }

  prune(): Promise<number> {
    return this.postRepo.prune(this.clock.now() - TREND_RETENTION_DAYS * DAY);
  }

  private recordFetchedPage(fetchedPosts: FetchedPost[], sourceId: string, fetchedAt: number): Promise<number> {
    return this.postRepo.recordFetchedPosts(
      fetchedPosts.map((post) => ({
        ...post,
        comments: post.comments ?? 0,
        sourceId,
        firstSeenAt: fetchedAt,
        lastSeenAt: fetchedAt,
        status: PostStatus.NEW,
      })),
    );
  }
}
