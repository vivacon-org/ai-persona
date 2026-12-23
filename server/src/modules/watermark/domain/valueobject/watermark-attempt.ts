import type { WatermarkExportedScriptInfo } from "./watermark-exported-script-info";
import type { WatermarkItemStatus } from "./watermark-item-status";
import type { WatermarkJobResult } from "./watermark-job-result";
import type { WatermarkVersionUpdateInfo } from "./watermark-version-update-info";

/** One run of the removal on one item, as it is stored. */
export type WatermarkAttempt = {
  id: string;
  itemId: string;
  status: `${WatermarkItemStatus}`;
  model: string | null;
  scriptId: string | null;
  scriptVersion: number | null;
  started: number;
  finished: number | null;
  phase: string;
  error: string | null;
  result: WatermarkJobResult | null;
  exportedScript: WatermarkExportedScriptInfo | null;
  versionUpdate: WatermarkVersionUpdateInfo | null;
  /** A script version the attempt prepared and the user has not saved yet. */
  versionCandidate: { scriptSource: string; description?: string } | null;
  logs: string[];
};
