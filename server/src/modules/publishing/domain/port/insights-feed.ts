import type { MediaMetrics } from "@/modules/publishing/domain/valueobject/media-metrics";

/** Reads insights of her own posts. */
export interface InsightsFeed {
  metrics(mediaId: string): Promise<MediaMetrics>;
  /** Finds the media id of a post she made by hand, from its permalink. */
  findMediaId(permalink: string): Promise<string | null>;
}
