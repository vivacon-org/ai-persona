import type { JsonObject } from "../../../shared/domain/valueobject/json-value";
import type { CustomWatermarkScript } from "../../domain/custom-scripts";

export type WatermarkClassificationMatch = {
  script: CustomWatermarkScript;
  message: string;
  details?: JsonObject;
};
