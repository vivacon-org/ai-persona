import type { CustomWatermarkScript } from "@/features/watermark/utils/custom-scripts";

export type WatermarkMediaKind = "video" | "image";
export type WatermarkMode = "general" | "custom";

export type WatermarkMediaInfo = {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
};

/** A Gemini model that can run General watermark removal. */
export type WatermarkModel = {
  id: string;
  name: string;
  default: boolean;
};

/** Whether General watermark removal can run (it needs the Gemini API key) and which models it offers. */
export type WatermarkEngineStatus = {
  available: boolean;
  models: WatermarkModel[];
  blocked?: string;
};

export enum WatermarkItemStatus {
  READY = "ready",
  QUEUED = "queued",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export function canStartWatermarkItem(status: `${WatermarkItemStatus}`): boolean {
  return (
    status === WatermarkItemStatus.READY ||
    status === WatermarkItemStatus.FAILED ||
    status === WatermarkItemStatus.CANCELLED
  );
}

export type WatermarkJobResult = {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
};

export type WatermarkItemView = {
  id: string;
  media: WatermarkMediaInfo;
  hasThumb: boolean;
  status: `${WatermarkItemStatus}`;
  model: string | null;
  scriptId?: string;
  scriptVersion?: number;
  started: number | null;
  finished: number | null;
  phase: string;
  progress: number | null;
  cancel: boolean;
  error: string | null;
  logCount: number;
  result: WatermarkJobResult | null;
  pendingScriptMatch?: WatermarkScriptMatch | null;
  exportedScript?: WatermarkExportedScriptInfo | null;
  versionUpdate?: WatermarkVersionUpdateInfo | null;
};

export type WatermarkStatusView = {
  supported: boolean;
  reason?: string;
  running: boolean;
  activeItemId: string | null;
  uploading: boolean;
  items: WatermarkItemView[];
  scripts?: CustomWatermarkScript[];
  logsItemId: string | null;
  logs: string[];
  logOffset: number;
  logNext: number;
  logMore: boolean;
};

export type WatermarkScriptDecision = "use-script" | "continue-ai";

export type WatermarkScriptMatch = {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  version: number;
  message: string;
};

export type WatermarkExportedScriptInfo = {
  id: string;
  name: string;
  scriptFile: string;
};

export type WatermarkVersionUpdateInfo = {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  ready: boolean;
  saved: boolean;
  version?: number;
  reason?: string;
};

/** One run of the removal, from the history. */
export type WatermarkHistoryEntry = {
  id: string;
  itemId: string;
  name: string;
  kind: WatermarkMediaKind;
  status: WatermarkItemView["status"];
  model: string | null;
  scriptId: string | null;
  scriptVersion: number | null;
  started: number;
  finished: number | null;
  error: string | null;
  resultName: string | null;
  removed: boolean;
};

export type WatermarkHistoryPage = {
  attempts: WatermarkHistoryEntry[];
  /** Asks for the following page; null on the last one. */
  next: string | null;
};
