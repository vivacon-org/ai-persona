/** What a post check needs to know about each image or video. */
export type ImageFacts = {
  file: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
};
