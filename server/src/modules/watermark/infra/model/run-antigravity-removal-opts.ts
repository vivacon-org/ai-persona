import type { AntigravityAuthMode, WatermarkMediaKind } from "../../domain/types";

export interface RunAntigravityRemovalOpts {
  sourcePath: string;
  kind: WatermarkMediaKind;
  outputPath: string;
  authMode: AntigravityAuthMode;
  apiKey: string;
  model: string;
  effort: string | null;
  referenceImages: { path: string; mime: string }[];
  frameSize: { width: number; height: number } | null;
  deadlineMs: number;
  signal: AbortSignal;
  onPhase: (phase: string) => void;
  onLog: (line: string) => void;
  onOutputReady?: () => void;
  validateOutput: (candidatePath: string) => boolean;
}
