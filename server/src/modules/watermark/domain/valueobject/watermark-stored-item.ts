import type { WatermarkAttempt } from "./watermark-attempt";
import type { WatermarkMediaInfo } from "./watermark-media-info";

/** An item of the saved media list, with its latest attempt (null: never started). */
export type WatermarkStoredItem = {
  id: string;
  media: WatermarkMediaInfo;
  attempt: WatermarkAttempt | null;
};
