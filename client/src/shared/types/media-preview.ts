import type { MediaItem } from "./media-item";

export type PreviewMedia = MediaItem & {
  label: string;
  originalUrl?: string;
};

export type MediaSelection = {
  items: readonly PreviewMedia[];
  index: number;
  action?: { label: string; onChoose: (index: number) => void };
};
