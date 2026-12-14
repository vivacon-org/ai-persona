import type { CustomWatermarkScript } from "../custom-scripts";
import type { WatermarkScriptDecision } from "../valueobject/watermark-script-decision";
import type { AntigravityAccountStatus } from "../valueobject/antigravity-account-status";
import type { AntigravityAuthMode } from "../valueobject/antigravity-auth-mode";
import type { WatermarkItemView } from "../valueobject/watermark-item-view";
import type { WatermarkMediaSlice } from "../valueobject/watermark-media-slice";
import type { WatermarkRunOptions } from "../valueobject/watermark-run-options";
import type { WatermarkStatusView } from "../valueobject/watermark-status-view";

/** Queue and processing operations for a watermark workspace. */
export interface WatermarkRunner {
  accountStatus(forceRefresh?: boolean): Promise<AntigravityAccountStatus>;
  setAuthMode(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus>;
  changeAuth(
    action: "authenticate" | "sign-out" | "cancel" | "submit-code",
    code?: string,
  ): Promise<AntigravityAccountStatus>;
  status(itemId?: string, logOffset?: number): Promise<WatermarkStatusView>;
  uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView>;
  fetchFromUrl(url: string): Promise<WatermarkItemView>;
  removeItem(itemId: string): Promise<void>;
  reorderItems(ids: string[]): Promise<WatermarkItemView[]>;
  start(opts: WatermarkRunOptions, itemId?: string): Promise<{ started: true; count: number }>;
  stop(itemId?: string): Promise<{ stopping: boolean }>;
  readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  readMedia(
    itemId: string,
    which: "before" | "after",
    rangeHeader?: string | null,
  ): Promise<WatermarkMediaSlice | null>;
  listScripts?(): Promise<CustomWatermarkScript[]>;
  renameScript?(scriptId: string, name: string): Promise<CustomWatermarkScript>;
  resolveScriptDecision?(itemId: string, decision: WatermarkScriptDecision): Promise<WatermarkItemView>;
  updateWatermarkScriptVersion?(itemId: string): Promise<WatermarkItemView>;
}
