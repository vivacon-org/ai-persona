import type { CustomWatermarkScript } from "../../domain/custom-scripts";

export interface WatermarkClassificationMatch {
  script: CustomWatermarkScript;
  message: string;
  details?: Record<string, unknown>;
}
