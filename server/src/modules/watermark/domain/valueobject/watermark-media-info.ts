import type { WatermarkMediaKind } from "./watermark-media-kind";

export interface WatermarkMediaInfo {
  name: string;
  kind: WatermarkMediaKind;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sourceUrl: string | null;
}
