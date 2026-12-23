import type {
  WatermarkItemStatus,
  WatermarkJobResult,
  WatermarkMediaInfo,
  WatermarkScriptMatch,
  WatermarkScriptDecision,
  WatermarkExportedScriptInfo,
  WatermarkVersionUpdateInfo,
} from "@/modules/watermark/domain/types";

export type QueueEntry = {
  id: string;
  /** The running or latest attempt (watermark_attempts.id); null before the first one. */
  attemptId: string | null;
  folder: string;
  sourcePath: string;
  thumbPath: string | null;
  outputPath: string | null;
  media: WatermarkMediaInfo;
  status: WatermarkItemStatus;
  model: string | null;
  scriptId: string | null;
  scriptVersion: number | null;
  started: number | null;
  finished: number | null;
  phase: string;
  progress: number | null;
  cancel: boolean;
  error: string | null;
  logs: string[];
  result: WatermarkJobResult | null;
  abort: AbortController | null;
  pendingScriptMatch: WatermarkScriptMatch | null;
  pendingDecisionResolver: ((decision: WatermarkScriptDecision) => void) | null;
  exportedScript: WatermarkExportedScriptInfo | null;
  versionUpdate: WatermarkVersionUpdateInfo | null;
  versionCandidate: { scriptSource: string; description?: string } | null;
};
