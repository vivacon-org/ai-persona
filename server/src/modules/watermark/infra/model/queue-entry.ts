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
  folder: string;
  sourcePath: string;
  thumbPath: string | null;
  outputPath: string | null;
  media: WatermarkMediaInfo;
  status: WatermarkItemStatus;
  model: string | null;
  scriptId: string | null;
  scriptVersion: number | null;
  effort: string | null;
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
