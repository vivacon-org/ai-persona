import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { CustomWatermarkScript } from "@/modules/watermark/domain/custom-scripts";

export type WatermarkClassificationMatch = {
  script: CustomWatermarkScript;
  message: string;
  details?: JsonObject;
};
