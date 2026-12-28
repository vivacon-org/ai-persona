import type { DraftJson } from "./draft-json";
import type { VideoShotJson } from "./video-shot-json";

export type BriefJson = DraftJson & {
  shot?: string;
  moment?: string;
  medium?: string;
  style?: string;
  pose?: string;
  outfit?: string;
  setting?: string;
  lighting?: string;
  camera?: string;
  mood?: string;
  concept?: string;
  music?: string;
  look?: string;
  others?: string;
  cuts?: string[];
  shots?: VideoShotJson[];
};
