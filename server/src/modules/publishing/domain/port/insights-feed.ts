import type { MediaMetrics } from "@/modules/publishing/domain/valueobject/media-metrics";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";

/** Reads insights of her own posts on one network. */
export interface InsightsFeed {
  readonly platform: Platform;
  readonly name: string;
  /** Whether an account is connected (no call to the network). */
  ready(): Promise<boolean>;
  metrics(mediaId: string): Promise<MediaMetrics>;
  /** Finds the media id of a post she made by hand, from its permalink. */
  findMediaId(permalink: string): Promise<string | null>;
}
