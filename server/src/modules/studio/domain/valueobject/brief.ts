import type { BriefPart } from "./brief-part";
import type { TextMode } from "./text-mode";
import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";

export type Brief = {
  pose: string;
  outfit: string;
  setting: string;
  lighting: string;
  camera: string; // framing, as a phone photo
  mood: string;
  shot?: string; // who took it: selfie, a friend's phone, mirror, phone on a timer (older briefs have none)
  moment?: string; // the candid action she is in the middle of
  // Video prompts only (the reference is a Reel):
  action?: string; // what she does from start to end of the clip
  cameraMove?: string; // how the phone moves while filming
  sound?: string; // older briefs: every sound; now each part has its own
  look?: string; // color, contrast and sharpness of the picture
  music?: string; // genre, tempo and feel; left out when there is no music
  concept?: string; // why the video works: its hook and its payoff
  parts?: BriefPart[]; // the clips to make, in order (older briefs have none)
  textMode?: TextMode;
  videoUrl?: string; // the public link the AI watched, when the user gave one
  writtenFrom?: "video" | "cover"; // cover: the AI never saw the video, so the action is a guess
};

/** What Flow should make for a media item: a photo, or a short video when the reference is a Reel. */
export type PromptKind = "image" | "video";

export const promptKindOf: (m: MediaItem | undefined) => PromptKind = (m: MediaItem | undefined): PromptKind =>
  m?.type === "VIDEO" ? "video" : "image";
