import type { CustomWatermarkScript } from "./custom-scripts";

export type WatermarkMediaKind = "video" | "image";
export type WatermarkMode = "general" | "custom";
export type WatermarkScriptDecision = "use-script" | "continue-ai";

export interface WatermarkScriptMatch {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  message: string;
}

export interface WatermarkExportedScriptInfo {
  id: string;
  name: string;
  scriptFile: string;
}

export interface WatermarkOverrideScriptInfo {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  ready: boolean;
  overridden: boolean;
  version?: number;
  reason?: string;
}

export type WatermarkRunOptions =
  | { model: string; effort?: string | null; minutes: number | null }
  | { scriptId: string; minutes: number | null };

export interface WatermarkMediaInfo {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sourceUrl: string | null;
}

export type AntigravityAuthMode = "oauth" | "api-key";

export interface AntigravityModel {
  id: string;
  name: string;
  default: boolean;
  efforts: string[];
  defaultEffort?: string | null;
}

export interface AntigravityQuotaWindow {
  name: string;
  remaining: number | null;
  resetsAt: string | null;
}

export interface AntigravityQuotaGroup {
  name: string;
  description?: string | null;
  windows: AntigravityQuotaWindow[];
}

export interface AntigravityAccountStatus {
  supported: boolean;
  authMode: AntigravityAuthMode;
  apiKeySet: boolean;
  authenticated: boolean | null;
  available: boolean;
  models: AntigravityModel[];
  blocked?: string;
  error?: string;
  authPending?: "authenticate" | "sign-out";
  authUrl?: string;
  authNeedsCode?: boolean;
  authError?: string;
  quota?: { groups?: AntigravityQuotaGroup[]; error?: string; updatedAt?: number };
}

export enum WatermarkItemStatus {
  READY = "ready",
  QUEUED = "queued",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export function canStartWatermarkItem(status: `${WatermarkItemStatus}`): boolean {
  return status === WatermarkItemStatus.READY || status === WatermarkItemStatus.FAILED || status === WatermarkItemStatus.CANCELLED;
}

export interface WatermarkJobResult {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
}

export interface WatermarkItemView {
  id: string;
  media: WatermarkMediaInfo;
  hasThumb: boolean;
  status: `${WatermarkItemStatus}`;
  model: string | null;
  scriptId?: string;
  effort: string | null;
  started: number | null;
  finished: number | null;
  deadline: number;
  phase: string;
  progress: number | null;
  cancel: boolean;
  error: string | null;
  logCount: number;
  result: WatermarkJobResult | null;
  pendingScriptMatch?: WatermarkScriptMatch | null;
  exportedScript?: WatermarkExportedScriptInfo | null;
  overrideScript?: WatermarkOverrideScriptInfo | null;
}

export interface WatermarkStatusView {
  supported: boolean;
  reason?: string;
  running: boolean;
  activeItemId: string | null;
  uploading: boolean;
  fetchingUrl: boolean;
  items: WatermarkItemView[];
  scripts?: CustomWatermarkScript[];
  logsItemId: string | null;
  logs: string[];
  logOffset: number;
  logNext: number;
  logMore: boolean;
}

export interface WatermarkMediaSlice {
  bytes: Uint8Array;
  total: number;
  start: number;
  end: number;
  partial: boolean;
  mime: string;
  name: string;
}

/** Queue and processing operations for a watermark workspace. */
export interface WatermarkRunner {
  accountStatus(forceRefresh?: boolean): Promise<AntigravityAccountStatus>;
  setAuthMode(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus>;
  changeAuth(action: "authenticate" | "sign-out" | "cancel" | "submit-code", code?: string): Promise<AntigravityAccountStatus>;
  status(itemId?: string, logOffset?: number): Promise<WatermarkStatusView>;
  uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView>;
  fetchFromUrl(url: string): Promise<WatermarkItemView>;
  removeItem(itemId: string): Promise<void>;
  reorderItems(ids: string[]): Promise<WatermarkItemView[]>;
  start(opts: WatermarkRunOptions, itemId?: string): Promise<{ started: true; count: number }>;
  stop(itemId?: string): Promise<{ stopping: boolean }>;
  listScripts?(): Promise<CustomWatermarkScript[]>;
  renameScript?(scriptId: string, name: string): Promise<CustomWatermarkScript>;
  resolveScriptDecision?(itemId: string, decision: WatermarkScriptDecision): Promise<WatermarkItemView>;
  overrideWatermarkScript?(itemId: string): Promise<WatermarkItemView>;
  readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  readMedia(itemId: string, which: "before" | "after", rangeHeader?: string | null): Promise<WatermarkMediaSlice | null>;
}
