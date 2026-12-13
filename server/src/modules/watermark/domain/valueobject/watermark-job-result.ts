import type { WatermarkMediaKind } from "./watermark-media-kind";

export interface WatermarkJobResult {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
}
