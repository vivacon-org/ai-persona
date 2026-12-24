import type { MediaItem } from "./media-item";

export type PreviewMedia = MediaItem & {
  label: string;
  originalUrl?: string;
  /** The trend post of a single video: the server can look its video up when `url` is missing or expired. */
  postId?: string;
};

export type MediaSelection = {
  items: readonly PreviewMedia[];
  index: number;
  fixedSize?: boolean;
  action?: { label: string; onChoose: (index: number) => void };
};
