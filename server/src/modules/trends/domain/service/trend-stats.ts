import type { HashtagCache } from "@/modules/trends/domain/port/hashtag-cache";
import type { SourceStatsRepo } from "@/modules/trends/domain/port/source-stats-repo";

/** Trend budget & follower growth stats (hashtag weekly window, source follower growth). */
export class TrendStatsService {
  constructor(
    private hashtagCache: HashtagCache,
    private sourceStatsRepo: SourceStatsRepo,
  ) {}

  hashtagWindow(since: number, week: number): Promise<{ name: string; lastUsedAt: number; freeAt: number }[]> {
    return this.hashtagCache.window(since, week);
  }

  hashtagsUsedSince(since: number): Promise<number> {
    return this.hashtagCache.usedSince(since);
  }

  sourceGrowth(
    since: number,
  ): Promise<{ sourceId: string; followers: number; before: number | null; beforeAt: number | null }[]> {
    return this.sourceStatsRepo.growth(since);
  }

  pruneSourceStats(before: number): Promise<void> {
    return this.sourceStatsRepo.prune(before);
  }
}
