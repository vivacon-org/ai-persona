import type { WatermarkHistoryEntry } from "./watermark-history-entry";

/** Attempts, newest first. next: the id to ask the following page with, null on the last one. */
export type WatermarkHistoryPage = {
  attempts: WatermarkHistoryEntry[];
  next: string | null;
};
