import type { WatermarkItemStatus, WatermarkJobResult, WatermarkMediaInfo, WatermarkScriptMatch, WatermarkScriptDecision, WatermarkExportedScriptInfo, WatermarkOverrideScriptInfo } from "../../domain/types";

export interface QueueEntry {
  id: string;
  folder: string;
  sourcePath: string;
  thumbPath: string | null;
  outputPath: string | null;
  media: WatermarkMediaInfo;
  status: WatermarkItemStatus;
  model: string | null;
  scriptId: string | null;
  effort: string | null;
  minutes: number | null;
  started: number | null;
  finished: number | null;
  deadline: number;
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
  overrideScript: WatermarkOverrideScriptInfo | null;
  overrideCandidate: { scriptSource: string; description?: string } | null;
}
