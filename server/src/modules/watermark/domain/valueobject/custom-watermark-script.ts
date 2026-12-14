import type { CustomWatermarkLogStep } from "./custom-watermark-log-step";
import type { WatermarkScriptVersion } from "./watermark-script-version";

export interface CustomWatermarkScript {
  readonly id: string;
  readonly name: string;
  readonly scriptFile: string;
  readonly source?: "builtin" | "exported";
  readonly version?: number;
  readonly versions?: readonly WatermarkScriptVersion[];
  readonly description?: string;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
  readonly logCollapses: readonly CustomWatermarkLogStep[];
}
