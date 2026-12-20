import type { FlowResult } from "@/features/studio/types";

export const shapeOk: (result: FlowResult) => boolean = (result: FlowResult) =>
  !result.width || !result.height || (result.width / result.height >= 0.79 && result.width / result.height <= 1.92);
