import type { BriefPart } from "./brief-part";
import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import type { ImageSize } from "@/modules/shared/domain/util/image-size";

export type Brief = {
  pose: string;
  outfit: string;
  setting: string;
  lighting: string;
  camera: string; // framing, as a phone photo
  mood: string;
  shot?: string; // who took it: selfie, a friend's phone, mirror, phone on a timer (older briefs have none)
  moment?: string; // the candid action she is in the middle of
  // How the reference is made, when it is not an everyday phone photo or phone video (both are left out then):
  medium?: "photo" | "art"; // photo: a studio, film, flash or edited look; art: drawn, painted or animated
  style?: string; // the technique alone: light, colors and finish, or line work, shading and palette
  remake?: boolean; // the same picture or video again, only with another person (older briefs do not say)
  size?: ImageSize; // of a remade picture: the shape of the reference
  others?: string; // of a remake: everybody else in it, who stays; left out when she is alone (older briefs do not say)
  // Video prompts only (the reference is a Reel):
  action?: string; // what she does from start to end of the clip
  cameraMove?: string; // how the phone moves while filming
  sound?: string; // older briefs: every sound; now each part has its own
  look?: string; // color, contrast and sharpness of the picture (also of a remade photo)
  music?: string; // genre, tempo and feel; left out when there is no music
  concept?: string; // why the video works: its hook and its payoff
  parts?: BriefPart[]; // the clips to make, in order (older briefs have none)
  videoUrl?: string; // the public link the AI watched, when the user gave one
  writtenFrom?: "video" | "cover"; // cover: the AI never saw the video, so the action is a guess
};

/** What Flow should make for a media item: a photo, or a short video when the reference is a Reel. */
export type PromptKind = "image" | "video";

export const promptKindOf: (m: MediaItem | undefined) => PromptKind = (m: MediaItem | undefined): PromptKind =>
  m?.type === "VIDEO" ? "video" : "image";
