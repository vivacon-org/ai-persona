export type MediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";

export interface MediaItem {
  type: "IMAGE" | "VIDEO";
  url: string | null; // full image or video; Meta may leave it out for other accounts' reels
  thumbnailUrl: string | null;
}

/** Largest Flow upload, image or video (Workers KV keeps 25 MB per value). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Upload types and the file extension each is saved with. Flow videos are MP4; MOV is what phones export. */
export const UPLOAD_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov",
};

export const isVideoFile = (key: string): boolean => /\.(mp4|mov)$/i.test(key);

export const imageUrlOf = (item: MediaItem | undefined): string | null =>
  item ? (item.type === "VIDEO" ? item.thumbnailUrl : item.url ?? item.thumbnailUrl) : null;
