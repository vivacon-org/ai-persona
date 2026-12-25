import type { ReferenceImage } from "./image-gen";

/** One short vertical clip to make from a picture. */
export type GenerateVideoInput = {
  prompt: string;
  /** The clip starts with this picture: it already shows who is in it, the place and the light. */
  firstFrame: ReferenceImage;
  /** Each provider keeps it within what its model can make. */
  seconds: number;
};

export type GeneratedVideo = {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
};
