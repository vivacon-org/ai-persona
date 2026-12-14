export type MediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";

export type MediaItem = {
  type: "IMAGE" | "VIDEO";
  url: string | null; // full image or video; Meta may leave it out for other accounts' reels
  thumbnailUrl: string | null;
};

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

export const isVideoFile: (key: string) => boolean = (key: string): boolean => /\.(mp4|mov)$/i.test(key);

/** Content-Type of a stored media file, from its extension. */
export const contentTypeOf: (key: string) => string = (key: string): string =>
  key.endsWith(".png")
    ? "image/png"
    : key.endsWith(".webp")
      ? "image/webp"
      : key.endsWith(".mp4")
        ? "video/mp4"
        : key.endsWith(".mov")
          ? "video/quicktime"
          : "image/jpeg";

export const imageUrlOf: (mediaItem: MediaItem | undefined) => string | null = (
  mediaItem: MediaItem | undefined,
): string | null =>
  mediaItem ? (mediaItem.type === "VIDEO" ? mediaItem.thumbnailUrl : (mediaItem.url ?? mediaItem.thumbnailUrl)) : null;
