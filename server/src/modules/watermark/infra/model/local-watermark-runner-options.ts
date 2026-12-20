import type { WatermarkMediaKind } from "@/modules/watermark/domain/types";
import type { AntigravityRemovalResult } from "./antigravity-removal-result";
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
    effort: string | null;
    signal: AbortSignal;
    onPhase: (phase: string) => void;
    onLog: (line: string) => void;
    onOutputReady: () => void;
  }) => Promise<AntigravityRemovalResult | void>;
  exportScriptFn?: typeof autoExportWatermarkScript;
  prepareScriptFn?: typeof prepareWatermarkScript;
};
