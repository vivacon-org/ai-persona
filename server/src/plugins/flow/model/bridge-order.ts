import type { ReferenceImage } from "@/modules/character";

/** What the bridge is asked to make. */
export type BridgeOrder = {
  kind: "image" | "video";
  prompt: string;
  pictures: readonly ReferenceImage[];
  timeoutMs: number;
  /** A 9:16 picture: the user records the steps for it apart, because the format is chosen in Flow. */
  tall?: boolean;
};
