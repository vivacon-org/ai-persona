import type { WatermarkItemStatus } from "./watermark-item-status";
import type { WatermarkJobResult } from "./watermark-job-result";
import type { WatermarkMediaInfo } from "./watermark-media-info";

export interface WatermarkItemView {
  id: string;
  media: WatermarkMediaInfo;
  hasThumb: boolean;
  status: `${WatermarkItemStatus}`;
  model: string | null;
  scriptId?: string;
  effort: string | null;
  started: number | null;
  finished: number | null;
  deadline: number;
  phase: string;
  progress: number | null;
  cancel: boolean;
  error: string | null;
  logCount: number;
  result: WatermarkJobResult | null;
}
