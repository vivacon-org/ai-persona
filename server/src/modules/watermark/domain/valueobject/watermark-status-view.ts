import type { CustomWatermarkScript } from "@/modules/watermark/domain/custom-scripts";
import type { WatermarkItemView } from "./watermark-item-view";

export type WatermarkStatusView = {
  supported: boolean;
  reason?: string;
  running: boolean;
  activeItemId: string | null;
  uploading: boolean;
  fetchingUrl: boolean;
  items: WatermarkItemView[];
  logsItemId: string | null;
  logs: string[];
  logOffset: number;
  logNext: number;
  logMore: boolean;
  scripts?: CustomWatermarkScript[];
};
