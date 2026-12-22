import type { Platform } from "./platform";
import type { MediaMetrics } from "./media-metrics";

export type MetricsRow = MediaMetrics & {
  publicationId: string;
  platform: Platform;
  at: number;
  mediaId: string | null;
  error: string | null;
};
