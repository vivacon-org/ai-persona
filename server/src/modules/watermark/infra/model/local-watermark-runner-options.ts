import type { WatermarkMediaKind } from "@/modules/watermark/domain/types";
import type { GeminiRemovalResult } from "./gemini-removal-result";
import type {
  classifyWatermarkWithScripts,
  runCustomWatermarkScript,
} from "@/modules/watermark/infra/custom-runner-node";
import type { autoExportWatermarkScript, prepareWatermarkScript } from "@/modules/watermark/infra/export-script-node";

export type LocalWatermarkRunnerOptions = {
  repoRoot?: string;
  classifyFn?: typeof classifyWatermarkWithScripts;
  runScriptFn?: typeof runCustomWatermarkScript;
  generalRepairFn?: (opts: {
    sourcePath: string;
    kind: WatermarkMediaKind;
    outputPath: string;
    workDir: string;
    model: string;
    signal: AbortSignal;
    onPhase: (phase: string) => void;
    onLog: (line: string) => void;
    onOutputReady: () => void;
  }) => Promise<GeminiRemovalResult | void>;
  exportScriptFn?: typeof autoExportWatermarkScript;
  prepareScriptFn?: typeof prepareWatermarkScript;
};
