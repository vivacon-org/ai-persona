import type { RunMedia } from "./run-media";
import type { RunWatermark } from "./run-watermark";

/** One picture or clip of a post. */
export type RunSlide = {
  /** Which picture or video of the trend gave the idea. */
  index: number;
  media: RunMedia;
  /** The finished picture or clip; null while it is still to be made. */
  resultId: string | null;
  /** The user's own file for it, until it is its turn to be cleaned and checked. */
  ownId: string | null;
  /** What the quality check and the watermark step said about it. */
  score: number | null;
  problems: string[];
  watermark: RunWatermark | null;
};
