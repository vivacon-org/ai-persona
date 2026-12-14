import type { CustomWatermarkScript } from "../../domain/custom-scripts";

export type AutoExportScriptResult = {
  exported: boolean;
  script?: CustomWatermarkScript;
  reason?: string;
};
