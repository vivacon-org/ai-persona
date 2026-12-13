import type { DraftJson } from "./draft-json";

export interface BriefJson extends DraftJson {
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
}
