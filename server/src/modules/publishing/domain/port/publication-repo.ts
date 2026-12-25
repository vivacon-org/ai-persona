import type { Publication } from "@/modules/publishing/domain/entity/publication";
import type { PublicationAssetFilter } from "@/modules/publishing/domain/valueobject/publication-asset-filter";

export interface PublicationRepo {
  find(id: string): Promise<Publication | null>;
  list(): Promise<Publication[]>;
  /** Scheduled posts whose time has come (scheduled_at <= now), oldest first. */
  dueScheduledIds(now: number): Promise<string[]>;
  /** Posts still "publishing" whose last update is older than updatedBefore. */
  findStalePublishing(updatedBefore: number): Promise<Publication[]>;
  /** True when a scheduled post is due or a "publishing" post is stale (cheap cron check). */
  hasDueOrStale(now: number, updatedBefore: number): Promise<boolean>;
  /** Distinct media IDs used by the publications matching the filter. */
  assetIds(filter?: PublicationAssetFilter): Promise<Set<string>>;
  /** Published posts per offer they promote. */
  publishedByOffer(): Promise<Map<string, number>>;
  /** Inserts or overwrites; bumps the version of an existing row. */
  save(p: Publication): Promise<void>;
  /**
   * Writes next (row and children, atomically) only if the stored version still equals previous.version.
   * Returns next as stored (version previous.version + 1), or null when the post changed meanwhile and nothing was written.
   */
  saveIfUnchanged(previous: Publication, next: Publication): Promise<Publication | null>;
  remove(id: string): Promise<void>;
}
