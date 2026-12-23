import type { ReactNode } from "react";
import type { Notify, Status } from "./index";

type MediaTarget = {
  resultId: string;
  file: string;
  disabled: boolean;
  onAccepted: () => Promise<void>;
};

export type StudioWatermarkSlot = { renderWatermark?: ((target: MediaTarget) => ReactNode) | undefined };
export type StudioWatermarkProps = MediaTarget & { notify: Notify; features: NonNullable<Status["features"]> };
