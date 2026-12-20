import type { AnchorKind, RemovalEngineMode } from "@/modules/watermark/infra/export-script-node";
import type { EmbeddedRepairScript } from "./embedded-repair-script";

export type CalibratedWatermarkProfile = {
  version: number;
  name: string;
  generatedAt: string;
  refWidth: number;
  refHeight: number;
  anchor: AnchorKind;
  box: { x: number; y: number; w: number; h: number };
  removalPadPx: number;
  anchorMetrics: {
    shortSide: number;
    marginXFrac: number;
    marginYFrac: number;
    wFrac: number;
    hFrac: number;
    rx: number;
    ry: number;
    rw: number;
    rh: number;
  };
  mode: RemovalEngineMode;
  overlayColor: [number, number, number];
  peakAlpha: number;
  alphaMapW: number;
  alphaMapH: number;
  alphaMapB64: string | null;
  polarity: -1 | 0 | 1;
  sigW: number;
  sigH: number;
  signedTemplateB64: string;
  activeMaskB64: string;
  expectedContrast: number;
  minContrast: number;
  repairScript?: EmbeddedRepairScript | null;
};
