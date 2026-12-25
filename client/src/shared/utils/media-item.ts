import type { MediaItem } from "@/shared/types";

/** Largest Flow upload, image or video (Workers KV keeps 25 MB per value). */
export const MAX_UPLOAD_BYTES: number = 25 * 1024 * 1024;

/** Upload types and the file extension each is saved with. Flow videos are MP4; MOV is what phones export. */
export const UPLOAD_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** What a file picker offers. Some systems know MOV only by its ending. */
export const IMAGE_ACCEPT: string = "image/png,image/jpeg,image/webp";
export const VIDEO_ACCEPT: string = "video/mp4,video/quicktime,.mov";
export const MEDIA_ACCEPT: string = `${IMAGE_ACCEPT},${VIDEO_ACCEPT}`;

export const isVideoFile: (key: string) => boolean = (key: string): boolean => /\.(mp4|mov)$/i.test(key);

export const imageUrlOf: (item: MediaItem | undefined) => string | null = (
  item: MediaItem | undefined,
): string | null => (item ? (item.type === "VIDEO" ? item.thumbnailUrl : (item.url ?? item.thumbnailUrl)) : null);
