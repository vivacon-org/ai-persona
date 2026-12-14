import type { DraftJson } from "./draft-json";

export type BriefJson = DraftJson & {
  shot?: string;
  moment?: string;
  pose?: string;
  outfit?: string;
  setting?: string;
  lighting?: string;
  camera?: string;
  mood?: string;
  action?: string;
  camera_move?: string;
  sound?: string;
};
