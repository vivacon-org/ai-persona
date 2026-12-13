import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "@/shared/lib/media-item";

export interface Status {
  meta: boolean;
  metaUsage: number;
  metaPausedUntil: number | null;
  gemini: boolean;
  geminiUsage: { model: string; used: number; limit: { rpm: number; rpd: number } | null }[];
  hashtagsThisWeek: number;
  autoPublish: boolean;
  accountEveryHours: number;
  hashtagEveryHours: number;
  accountPriority: number;
  quotaResetsAt: number;
  features?: { watermarkGeneralTab?: boolean; watermarkCustomAvailable?: boolean };
}

export interface AuthStatus {
  needsSetup: boolean;
  loggedIn: boolean;
}

export interface KeyInfo {
  name: string;
  label: string;
  secret: boolean;
  group: "meta" | "gemini" | "antigravity";
  set: boolean;
  hint: string;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = json !== undefined ? { "Content-Type": "application/json" } : rest.headers;
  const body = json !== undefined ? JSON.stringify(json) : rest.body;
  const response = await fetch(path, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    ...(headers !== undefined ? { headers } : {}),
    ...(body !== undefined ? { body } : {}),
  });
  const data = await response.json().catch(() => ({}));
  // Logged out (cookie expired or password changed elsewhere): App shows the login page.
  if (response.status === 401 && !path.startsWith("/api/auth/")) dispatchEvent(new Event("aip:logged-out"));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${response.status}`);
  return data as T;
}

export const mediaUrl = (key: string) => "/media/" + key.split("/").map(encodeURIComponent).join("/");

export function ago(timestampMs: number): string {
  const minutes = Math.round((Date.now() - timestampMs) / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

export const compact = (value: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** True when focus is in a text field (keyboard shortcuts must not fire then). */
export const typing = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement | null;
  return !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
};

/**
 * Prepares one Flow file for upload: images are converted to JPEG (toJpeg), videos (MP4, MOV) are only measured.
 * Throws with a clear message for other types and for files over 25 MB, so nothing too big is sent.
 */
export async function prepareUpload(picked: File): Promise<{ file: File; width: number; height: number }> {
  // Some systems give no type for a video file: take it from the name, so it is never stored as a JPEG.
  const byName = /\.mp4$/i.test(picked.name) ? "video/mp4" : /\.mov$/i.test(picked.name) ? "video/quicktime" : "";
  const file = picked.type || !byName ? picked : new File([picked], picked.name, { type: byName });
  const video = file.type.startsWith("video/");
  if (video && !UPLOAD_TYPES[file.type]) throw new Error(`${file.name}: use an MP4 or MOV video`);
  const ready = video ? { file, ...(await videoSize(file).catch(() => ({ width: 0, height: 0 }))) }
    : await toJpeg(file).catch(() => ({ file, width: 0, height: 0 }));
  if (ready.file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is ${(ready.file.size / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
  return ready;
}

/** Width and height of a video file, read from its metadata in the browser. */
function videoSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const cleanup = () => URL.revokeObjectURL(url);
    video.preload = "metadata";
    video.onloadedmetadata = () => (cleanup(), resolve({ width: video.videoWidth, height: video.videoHeight }));
    video.onerror = () => (cleanup(), reject(new Error("Cannot read the video")));
    video.src = url;
  });
}

/**
 * Prepares a Flow image for Instagram: converts PNG / WEBP to JPEG (auto-publishing accepts JPEG only)
 * and measures its size. Runs in the browser, so the server needs no image library.
 */
async function toJpeg(file: File): Promise<{ file: File; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  if (file.type === "image/jpeg") {
    bitmap.close();
    return { file, width, height };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // transparent PNG areas become white, not black
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("JPEG conversion failed"))), "image/jpeg", 0.92));
  return { file: new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }), width, height };
}
