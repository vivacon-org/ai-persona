import type { VideoShot } from "./video-shot";

/** One clip to make in Flow. A video longer than one clip has several, made one by one and joined by the user. */
export type BriefPart = {
  seconds: number;
  shots: VideoShot[]; // in order, timed from 0 in every part
  onScreenText?: string; // every text of the clip, for the user to check; left out when there is none
};
