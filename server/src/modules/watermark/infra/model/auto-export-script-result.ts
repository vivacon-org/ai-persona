import type { CustomWatermarkScript } from "@/modules/watermark/domain/custom-scripts";

export type AutoExportScriptResult = {
  exported: boolean;
  script?: CustomWatermarkScript;
  reason?: string;
};
