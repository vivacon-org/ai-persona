import type { WatermarkItemStatus } from "./watermark-item-status";
import type { WatermarkMediaKind } from "./watermark-media-kind";

/** One line of the attempt history. */
export type WatermarkHistoryEntry = {
  id: string;
  itemId: string;
  name: string;
  kind: WatermarkMediaKind;
  status: `${WatermarkItemStatus}`;
  model: string | null;
  scriptId: string | null;
  scriptVersion: number | null;
  started: number;
  finished: number | null;
  error: string | null;
  resultName: string | null;
  /** The item was taken off the list, so its files are gone. */
  removed: boolean;
};
