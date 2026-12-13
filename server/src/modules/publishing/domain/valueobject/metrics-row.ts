import type { MediaMetrics } from "./media-metrics";

export interface MetricsRow extends MediaMetrics {
  publicationId: string;
  at: number;
  mediaId: string | null;
  error: string | null;
}
