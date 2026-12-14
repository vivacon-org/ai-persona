import { CandidateStatus, type Candidate } from "../../../studio";
import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import { PostStatus } from "../valueobject/post-status";
import type { Post } from "../entity/post";
import type { RankedPost } from "../valueobject/ranked-post";
import type { CandidateRepo } from "../../../studio";
import type { Clock } from "../../../shared/domain/port/clock";
import type { PostRepo } from "../port/post-repo";
import type { SourceRepo } from "../port/source-repo";
import { rank } from "./scoring";
import { DAY, newId } from "./shared";
import { DEFAULT_TREND_OPTIONS, type TrendOptions } from "../valueobject/trend-options";
import type { TrendQuery } from "../valueobject/trend-query";

/** The Trends list: ranking by growth, filters, and pick / skip. */
export class TrendsService {
  constructor(
    private sourceRepo: SourceRepo,
    private postRepo: PostRepo,
    private candidateRepo: CandidateRepo,
    private clock: Clock,
    private opts: TrendOptions = DEFAULT_TREND_OPTIONS,
  ) {}

  async list(query: TrendQuery = {}): Promise<RankedPost[]> {
    const now: number = this.clock.now();
    const maxAge: number = (query.maxAgeDays ?? 14) * DAY;
    const since: number = now - 45 * DAY;
    const posts: Post[] = (await this.postRepo.listSince(since)).filter((post) => now - post.postedAt <= maxAge);
    // Rank inside each source using all its recent posts, then filter what is shown.
    const snaps: Map<string, import("../../index").Snapshot[]> = await this.postRepo.snapshotsSince(since);
    // Only sources you watch now: paused or removed sources disappear from Trends at once (paused ones come back on resume).
    const allSources: import("../../index").Source[] = await this.sourceRepo.list();
    const watched: Set<string> = new Set(allSources.filter((source) => source.active).map((source) => source.id));
    const kindOf: Map<string, import("../../index").SourceKind> = new Map(
      allSources.map((source) => [source.id, source.kind]),
    );
    // Accounts you chose come first: their score counts accountPriority times. The badge still shows the real boost.
    const weight: (post: RankedPost) => number = (post: RankedPost) =>
      post.boost * (kindOf.get(post.sourceId) === "account" ? this.opts.accountPriority : 1);
    let ranked: RankedPost[] = rank(posts, snaps, now)
      .filter((post) => post.status === PostStatus.NEW && watched.has(post.sourceId))
      .sort(
        (a, b) => weight(b) - weight(a) || b.perHour - a.perHour || b.postedAt - a.postedAt || a.id.localeCompare(b.id),
      );
    if (query.sourceId === "kind:account" || query.sourceId === "kind:hashtag") {
      const kind: string = query.sourceId.slice(5);
      ranked = ranked.filter((post) => kindOf.get(post.sourceId) === kind);
    } else if (query.sourceId) ranked = ranked.filter((post) => post.sourceId === query.sourceId);
    if (query.type === "video") ranked = ranked.filter((post) => post.mediaType === "VIDEO");
    if (query.type === "carousel") ranked = ranked.filter((post) => post.mediaType === "CAROUSEL_ALBUM");
    if (query.type === "image") ranked = ranked.filter((post) => post.mediaType === "IMAGE");
    return ranked;
  }

  /** Moves the post to Candidates. Only the Instagram links are kept, no image files. */
  async pick(postId: string, mediaIndex = 0): Promise<Candidate> {
    const post: Post | null = await this.postRepo.find(postId);
    if (!post) throw new DomainError("Post not found", "not_found");
    if (post.status === PostStatus.PICKED) throw new DomainError("Already picked", "conflict");
    if (!post.media.length) throw new DomainError("This post has no image link. Fetch trends again and retry.");
    const candidate: Candidate = {
      id: newId(),
      postId,
      mediaIndex: Math.min(Math.max(0, mediaIndex), post.media.length - 1),
      media: post.media,
      ideas: post.media.map(() => null),
      status: CandidateStatus.WAITING,
      error: null,
      createdAt: this.clock.now(),
    };
    await this.candidateRepo.save(candidate);
    await this.postRepo.save({ ...post, status: PostStatus.PICKED });
    return candidate;
  }

  async setStatus(postId: string, status: Exclude<Post["status"], `${PostStatus.PICKED}`>) {
    const post: Post | null = await this.postRepo.find(postId);
    if (!post) throw new DomainError("Post not found", "not_found");
    if (post.status === PostStatus.PICKED) throw new DomainError("Picked posts are managed in Candidates", "conflict");
    await this.postRepo.save({ ...post, status });
  }
}
