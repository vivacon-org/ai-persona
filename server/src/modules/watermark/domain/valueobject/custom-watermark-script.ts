import type { CustomWatermarkLogStep } from "./custom-watermark-log-step";

export interface CustomWatermarkScript {
  readonly id: string;
  readonly name: string;
  readonly scriptFile: string;
  readonly source?: "builtin" | "exported";
  readonly version?: number;
  readonly description?: string;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
  readonly logCollapses: readonly CustomWatermarkLogStep[];
}
