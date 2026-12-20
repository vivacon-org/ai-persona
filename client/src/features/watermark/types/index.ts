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
  sourceUrl: string | null;
};

export type AntigravityAuthMode = "oauth" | "api-key";

export type AntigravityModel = {
  id: string;
  name: string;
  default: boolean;
  efforts: string[];
  defaultEffort?: string | null;
};

export type AntigravityQuotaWindow = {
  name: string;
  remaining: number | null;
  resetsAt: string | null;
};

export type AntigravityQuotaGroup = {
  name: string;
  description?: string | null;
  windows: AntigravityQuotaWindow[];
};

export type AntigravityAccountStatus = {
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
  effort: string | null;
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
  fetchingUrl: boolean;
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
