import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { PostStatus } from "@/modules/trends/domain/valueobject/post-status";
import type { Post } from "@/modules/trends/domain/entity/post";
import type { RankedPost } from "@/modules/trends/domain/valueobject/ranked-post";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { PostRepo } from "@/modules/trends/domain/port/post-repo";
import type { SourceRepo } from "@/modules/trends/domain/port/source-repo";
import { rank } from "./scoring";
import { DEFAULT_TREND_OPTIONS, type TrendOptions } from "@/modules/trends/domain/valueobject/trend-options";
import type { TrendQuery } from "@/modules/trends/domain/valueobject/trend-query";
import type { Snapshot, Source, SourceKind } from "@/modules/trends/index";

/** The Trends list: ranking by growth and skip/unskip status updates. */
export class TrendsService {
  constructor(
    private sourceRepo: SourceRepo,
    private postRepo: PostRepo,
    private clock: Clock,
    private opts: TrendOptions = DEFAULT_TREND_OPTIONS,
  ) {}

  async list(query: TrendQuery = {}): Promise<RankedPost[]> {
    const now: number = this.clock.now();
    const maxAge: number = (query.maxAgeDays ?? 14) * DAY;
    const since: number = now - Math.max(45 * DAY, maxAge);
    const posts: Post[] = (await this.postRepo.listSince(since)).filter((post) => now - post.postedAt <= maxAge);
    // Rank inside each source using all its recent posts, then filter what is shown.
    const snaps: Map<string, Snapshot[]> = await this.postRepo.snapshotsSince(since);
    // Only sources you watch now: paused or removed sources disappear from Trends at once (paused ones come back on resume).
    const allSources: Source[] = await this.sourceRepo.list();
    const watched: Set<string> = new Set(allSources.filter((source) => source.active).map((source) => source.id));
    const kindOf: Map<string, SourceKind> = new Map(allSources.map((source) => [source.id, source.kind]));
    // Accounts you chose come first: their score counts accountPriority times. The badge still shows the real boost.
    const weight: (post: RankedPost) => number = (post: RankedPost) =>
      post.boost * (kindOf.get(post.sourceId) === "account" ? this.opts.accountPriority : 1);
    let ranked: RankedPost[] = rank(posts, snaps, now)
      .filter((post) => post.status === PostStatus.NEW && watched.has(post.sourceId))
      .sort(
        (a, b) => weight(b) - weight(a) || b.perHour - a.perHour || b.postedAt - a.postedAt || a.id.localeCompare(b.id),
      );
    const sourceFilters: readonly string[] = query.sourceIds?.length
      ? query.sourceIds
      : query.sourceId
        ? [query.sourceId]
        : [];
    if (sourceFilters.length) {
      const selected: Set<string> = new Set(sourceFilters);
      ranked = ranked.filter(
        (post) => selected.has(post.sourceId) || selected.has(`kind:${kindOf.get(post.sourceId) ?? ""}`),
      );
    }
    if (query.type === "video") ranked = ranked.filter((post) => post.mediaType === "VIDEO");
    if (query.type === "carousel") ranked = ranked.filter((post) => post.mediaType === "CAROUSEL_ALBUM");
    if (query.type === "image") ranked = ranked.filter((post) => post.mediaType === "IMAGE");
    return ranked;
  }

  async setStatus(postId: string, status: Exclude<Post["status"], `${PostStatus.PICKED}`>): Promise<void> {
    const post: Post | null = await this.postRepo.find(postId);
    if (!post) throw new DomainError("Post not found", "not_found");
    if (post.status === PostStatus.PICKED) throw new DomainError("Picked posts are managed in Candidates", "conflict");
    await this.postRepo.save({ ...post, status });
  }
}
