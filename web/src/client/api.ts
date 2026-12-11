import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "../domain/model";
import type {
  Candidate, FlowResult, Platform, Post, Publication, PublishMode, RankedPost, Source,
} from "../domain/model";
import type {
  AntigravityAccountStatus, AntigravityAuthMode, AntigravityModel, WatermarkItemStatus, WatermarkItemView, WatermarkMediaInfo, WatermarkStatusView,
} from "../domain/ports";

export type {
  AntigravityAccountStatus, AntigravityAuthMode, AntigravityModel, Candidate, FlowResult, Platform, Post, Publication, PublishMode, RankedPost, Source,
  WatermarkItemStatus, WatermarkItemView, WatermarkMediaInfo, WatermarkStatusView,
};
export type CandidateView = Candidate & { post: Post | null; results: FlowResult[] };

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
  const res = await fetch(path, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    headers: json !== undefined ? { "Content-Type": "application/json" } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = await res.json().catch(() => ({}));
  // Logged out (cookie expired or password changed elsewhere): App shows the login page.
  if (res.status === 401 && !path.startsWith("/api/auth/")) dispatchEvent(new Event("aip:logged-out"));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const mediaUrl = (key: string) => "/media/" + key.split("/").map(encodeURIComponent).join("/");

export function ago(ms: number): string {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

export const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const fullCaption = (p: Pick<Publication, "caption" | "hashtags">) =>
  [p.caption.trim(), p.hashtags.map((h) => "#" + h).join(" ")].filter(Boolean).join("\n\n");

export interface Check {
  level: "error" | "warn";
  text: string;
}
export interface MetricsRow {
  publicationId: string;
  at: number;
  mediaId: string | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
  error: string | null;
}
export interface HashtagSlot {
  name: string;
  lastUsedAt: number;
  freeAt: number;
}
export interface Growth {
  sourceId: string;
  followers: number;
  before: number | null;
  beforeAt: number | null;
}

/** True when focus is in a text field (keyboard shortcuts must not fire then). */
export const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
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
  return new Promise((ok, bad) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = () => URL.revokeObjectURL(url);
    v.preload = "metadata";
    v.onloadedmetadata = () => (done(), ok({ width: v.videoWidth, height: v.videoHeight }));
    v.onerror = () => (done(), bad(new Error("Cannot read the video")));
    v.src = url;
  });
}

/**
 * Prepares a Flow image for Instagram: converts PNG / WEBP to JPEG (auto-publishing accepts JPEG only)
 * and measures its size. Runs in the browser, so the server needs no image library.
 */
export async function toJpeg(file: File): Promise<{ file: File; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  if (file.type === "image/jpeg") {
    bitmap.close();
    return { file, width, height };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // transparent PNG areas become white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("JPEG conversion failed"))), "image/jpeg", 0.92));
  return { file: new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }), width, height };
}
