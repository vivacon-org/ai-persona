import type { WatermarkAttempt } from "@/modules/watermark/domain/valueobject/watermark-attempt";
import type { WatermarkHistoryPage } from "@/modules/watermark/domain/valueobject/watermark-history-page";
import type { WatermarkMediaInfo } from "@/modules/watermark/domain/valueobject/watermark-media-info";
import type { WatermarkMode } from "@/modules/watermark/domain/valueobject/watermark-mode";
import type { WatermarkStoredItem } from "@/modules/watermark/domain/valueobject/watermark-stored-item";

/** The media list and all attempts, kept over restarts. */
export interface WatermarkHistoryRepo {
  /** The list in its order, each item with its latest attempt. */
  list(mode: WatermarkMode): Promise<WatermarkStoredItem[]>;
  /** Adds an item at the end of the list. */
  addItem(mode: WatermarkMode, id: string, media: WatermarkMediaInfo, now: number): Promise<void>;
  /** Takes an item off the list; its attempts stay in the history. */
  removeItem(id: string, now: number): Promise<void>;
  /** Saves the order of the list. */
  reorder(ids: readonly string[]): Promise<void>;
  /** Writes an attempt, new or changed. */
  saveAttempt(mode: WatermarkMode, attempt: WatermarkAttempt, now: number): Promise<void>;
  /** Ends attempts that were running when the server stopped, with this reason. */
  endInterrupted(mode: WatermarkMode, reason: string): Promise<void>;
  /** A page of attempts, newest first, after the attempt with this id. */
  history(mode: WatermarkMode, afterId: string | null, limit: number): Promise<WatermarkHistoryPage>;
  /** The log of one attempt; null when there is no such attempt. */
  logs(mode: WatermarkMode, attemptId: string): Promise<string[] | null>;
  /** Forgets attempts from before this time, except those of items still on the list. */
  prune(mode: WatermarkMode, before: number): Promise<void>;
}
