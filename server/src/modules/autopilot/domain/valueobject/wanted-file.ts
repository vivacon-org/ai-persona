import type { RunMedia } from "./run-media";

/** A picture or clip that is still missing: the user can make it elsewhere from the prompt and add it. */
export type WantedFile = {
  /** The place in the post, from 0. */
  place: number;
  /** Which idea it belongs to: the file is uploaded for this picture of the trend. */
  index: number;
  media: RunMedia;
  prompt: string;
};
