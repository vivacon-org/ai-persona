import type { WatermarkScriptMatch } from "./watermark-script-match";
import type { WatermarkExportedScriptInfo } from "./watermark-exported-script-info";
import type { WatermarkVersionUpdateInfo } from "./watermark-version-update-info";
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
  scriptVersion?: number;
  effort: string | null;
  started: number | null;
  finished: number | null;
  phase: string;
  progress: number | null;
  cancel: boolean;
  error: string | null;
  logCount: number;
  result: WatermarkJobResult | null;
  pendingScriptMatch?: WatermarkScriptMatch | null;
  exportedScript?: WatermarkExportedScriptInfo | null;
  versionUpdate?: WatermarkVersionUpdateInfo | null;
}
