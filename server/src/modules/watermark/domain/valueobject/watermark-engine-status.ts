import type { WatermarkModel } from "./watermark-model";

/** Whether General watermark removal can run (it needs GEMINI_API_KEY) and which models it offers. */
export type WatermarkEngineStatus = {
  available: boolean;
  models: WatermarkModel[];
  blocked?: string;
};
