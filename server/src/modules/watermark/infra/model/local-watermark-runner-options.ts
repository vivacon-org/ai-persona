import type { WatermarkMediaKind } from "../../domain/types";
import type { AntigravityRemovalResult } from "./antigravity-removal-result";
import type { classifyWatermarkWithScripts, runCustomWatermarkScript } from "../custom-runner-node";
import type { autoExportWatermarkScript, prepareWatermarkScript } from "../export-script-node";

export interface LocalWatermarkRunnerOptions {
  repoRoot?: string;
  classifyFn?: typeof classifyWatermarkWithScripts;
  runScriptFn?: typeof runCustomWatermarkScript;
  generalRepairFn?: (opts: {
    sourcePath: string;
    kind: WatermarkMediaKind;
    outputPath: string;
    workDir: string;
    model: string;
    effort: string | null;
    signal: AbortSignal;
    onPhase: (phase: string) => void;
    onLog: (line: string) => void;
    onOutputReady: () => void;
  }) => Promise<AntigravityRemovalResult | void>;
  exportScriptFn?: typeof autoExportWatermarkScript;
  prepareScriptFn?: typeof prepareWatermarkScript;
}
