import type { CustomWatermarkScript } from "../../domain/custom-scripts";

export interface AutoExportScriptResult {
  exported: boolean;
  script?: CustomWatermarkScript;
  reason?: string;
}
