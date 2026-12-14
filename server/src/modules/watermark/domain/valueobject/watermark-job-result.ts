import type { WatermarkMediaKind } from "./watermark-media-kind";

export type WatermarkJobResult = {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
};
