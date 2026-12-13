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

/** Content-Type of a stored media file, from its extension. */
export const contentTypeOf = (key: string): string =>
  key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : key.endsWith(".mp4") ? "video/mp4"
    : key.endsWith(".mov") ? "video/quicktime" : "image/jpeg";

export const imageUrlOf = (m: MediaItem | undefined): string | null =>
  m ? (m.type === "VIDEO" ? m.thumbnailUrl : m.url ?? m.thumbnailUrl) : null;

export interface MediaStore {
  put(key: string, bytes: Uint8Array): Promise<string>;
  read(key: string): Promise<Uint8Array>;
  /** Reads a remote file without storing it. */
  fetchRemote(url: string): Promise<Uint8Array>;
  /** A URL Meta can fetch, or null when the store is not public (local Mac). */
  publicUrl(key: string): string | null;
  /** Deletes a stored file. No error when it is already gone. */
  remove(key: string): Promise<void>;
}
