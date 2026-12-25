import type { ReferenceImage } from "@/modules/character";
import type { RunMedia } from "./run-media";

/** A finished picture or clip to look at. */
export type QualityQuestion = {
  kind: RunMedia;
  bytes: Uint8Array;
  /** Pictures of the persona, to compare the person with. May be empty. */
  references: readonly ReferenceImage[];
  /** What was asked for. */
  scene: string;
};
