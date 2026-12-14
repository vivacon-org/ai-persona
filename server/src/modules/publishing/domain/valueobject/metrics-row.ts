import type { MediaMetrics } from "./media-metrics";

export type MetricsRow = MediaMetrics & {
  publicationId: string;
  at: number;
  mediaId: string | null;
  error: string | null;
};
