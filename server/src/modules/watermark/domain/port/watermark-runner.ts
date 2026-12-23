import type { CustomWatermarkScript } from "@/modules/watermark/domain/custom-scripts";
import type { WatermarkScriptDecision } from "@/modules/watermark/domain/valueobject/watermark-script-decision";
import type { WatermarkEngineStatus } from "@/modules/watermark/domain/valueobject/watermark-engine-status";
import type { WatermarkHistoryPage } from "@/modules/watermark/domain/valueobject/watermark-history-page";
import type { WatermarkItemView } from "@/modules/watermark/domain/valueobject/watermark-item-view";
import type { WatermarkMediaSlice } from "@/modules/watermark/domain/valueobject/watermark-media-slice";
import type { WatermarkRunOptions } from "@/modules/watermark/domain/valueobject/watermark-run-options";
import type { WatermarkStatusView } from "@/modules/watermark/domain/valueobject/watermark-status-view";

/** Queue and processing operations for a watermark workspace. */
export interface WatermarkRunner {
  engineStatus(): Promise<WatermarkEngineStatus>;
  status(itemId?: string, logOffset?: number): Promise<WatermarkStatusView>;
  uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView>;
  removeItem(itemId: string): Promise<void>;
  reorderItems(ids: string[]): Promise<WatermarkItemView[]>;
  start(opts: WatermarkRunOptions, itemId?: string, readyOnly?: boolean): Promise<{ started: true; count: number }>;
  stop(itemId?: string): Promise<{ stopping: boolean }>;
  readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  readMedia(
    itemId: string,
    which: "before" | "after",
    rangeHeader?: string | null,
  ): Promise<WatermarkMediaSlice | null>;
  /** Attempts, newest first, after the attempt with this id (null: from the newest). */
  history?(afterId: string | null): Promise<WatermarkHistoryPage>;
  /** The log of one attempt; null when there is no such attempt. */
  attemptLogs?(attemptId: string): Promise<string[] | null>;
  /** Forgets attempts from before this time. */
  prune?(before: number): Promise<void>;
  listScripts?(): Promise<CustomWatermarkScript[]>;
  renameScript?(scriptId: string, name: string): Promise<CustomWatermarkScript>;
  resolveScriptDecision?(itemId: string, decision: WatermarkScriptDecision): Promise<WatermarkItemView>;
  updateWatermarkScriptVersion?(itemId: string): Promise<WatermarkItemView>;
}
