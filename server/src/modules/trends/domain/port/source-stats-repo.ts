export interface SourceStatsRepo {
  add(sourceId: string, at: number, followers: number): Promise<void>;
  /** Deletes readings before `before`, except the newest such one per source. */
  prune(before: number): Promise<void>;
  /** For each source: the newest count and the count about 7 days earlier (or the oldest one). */
  growth(
    since: number,
  ): Promise<{ sourceId: string; followers: number; before: number | null; beforeAt: number | null }[]>;
}
