import type { WatermarkMediaKind } from "@/modules/watermark/domain/types";
import type { WatermarkHistoryRepo } from "@/modules/watermark/domain/port/watermark-history-repo";
import type { GeminiRemovalResult } from "./gemini-removal-result";
import type {
  classifyWatermarkWithScripts,
  runCustomWatermarkScript,
} from "@/modules/watermark/infra/custom-runner-node";
import type { autoExportWatermarkScript, prepareWatermarkScript } from "@/modules/watermark/infra/export-script-node";

export type LocalWatermarkRunnerOptions = {
  /** Keeps the list and all attempts over restarts. Left out (tests): memory only. */
  historyRepo?: WatermarkHistoryRepo;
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
