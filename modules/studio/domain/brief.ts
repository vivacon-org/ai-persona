import type { MediaItem } from "../../shared/domain/media";

export interface Brief {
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
  sound?: string; // natural sound of the place
}

/** What Flow should make for a media item: a photo, or a short video when the reference is a Reel. */
export type PromptKind = "image" | "video";

export const promptKindOf = (m: MediaItem | undefined): PromptKind => (m?.type === "VIDEO" ? "video" : "image");

/** Caption, hashtags and alt text for the post, written by the same AI call as the brief. */
export interface PostDraft {
  caption: string;
  hashtags: string[];
  altText: string;
}
