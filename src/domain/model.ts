// Domain entities. Plain data, no I/O. Times are epoch milliseconds (UTC).

export type SourceKind = "account" | "hashtag";

export interface Source {
  id: string; // "account:cas.naf" or "hashtag:ootd"
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null; // Meta's bookmark for the next page ("load more"); null = no more
}

export type MediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";

export interface MediaItem {
  type: "IMAGE" | "VIDEO";
  url: string | null; // full image or video; Meta may leave it out for other accounts' reels
  thumbnailUrl: string | null;
}

export enum PostStatus {
  NEW = "new",
  PICKED = "picked",
  SKIPPED = "skipped",
}

export interface Post {
  id: string; // Instagram media id
  sourceId: string;
  username: string | null;
  permalink: string;
  mediaType: MediaType;
  productType: string | null; // FEED, REELS, ...
  caption: string;
  postedAt: number;
  media: MediaItem[];
  likes: number | null; // null when the account hides likes
  comments: number;
  firstSeenAt: number;
  lastSeenAt: number;
  status: `${PostStatus}`;
}

export interface Snapshot {
  postId: string;
  at: number;
  likes: number | null;
  comments: number;
}

/** What the trends tab shows for one post. */
export interface RankedPost extends Post {
  perHour: number; // interactions gained per hour (latest window)
  usual: number; // median perHour of the same source
  boost: number; // perHour / usual
}

export interface Brief {
  pose: string;
  outfit: string;
  setting: string;
  lighting: string;
  camera: string; // framing, as a phone photo
  mood: string;
  shot?: string; // who took it: selfie, a friend's phone, mirror, phone on a timer (older briefs have none)
  moment?: string; // the candid action she is in the middle of
  // Video prompts only (the reference is a Reel):
  action?: string; // what she does from start to end of the clip
  cameraMove?: string; // how the phone moves while filming
  sound?: string; // natural sound of the place
}

/** What Flow should make for a media item: a photo, or a short video when the reference is a Reel. */
export type PromptKind = "image" | "video";
export const promptKindOf = (m: MediaItem | undefined): PromptKind => (m?.type === "VIDEO" ? "video" : "image");

/** Caption, hashtags and alt text for the post, written by the same AI call as the brief. */
export interface PostDraft {
  caption: string;
  hashtags: string[];
  altText: string;
}

export enum CandidateStatus {
  WAITING = "waiting",
  PROMPTED = "prompted",
  DONE = "done",
  DISCARDED = "discarded",
}

/** The prompt for one image of a picked post, with the post draft from the same AI call. */
export interface Idea {
  brief: Brief;
  kind?: PromptKind; // older ideas have none: image
  prompt: string;
  draft: PostDraft | null;
  at: number;
}

/** A picked post on its way to a Flow image. Images stay on Instagram: we keep only their links. */
export interface Candidate {
  id: string;
  postId: string;
  mediaIndex: number; // the image shown now
  media: MediaItem[]; // Instagram links, refreshed from Meta when they expire
  ideas: (Idea | null)[]; // one prompt per image, same order as media
  status: `${CandidateStatus}`;
  error: string | null;
  createdAt: number;
}

export enum ResultStatus {
  PENDING = "pending",
  GOOD = "good",
  DISCARDED = "discarded",
}

/** One image made in Google Flow for a candidate. */
export interface FlowResult {
  id: string;
  candidateId: string;
  mediaIndex: number | null; // which image of the post it was made from
  file: string; // relative to the media folder
  width?: number | null; // pixels, measured in the browser at upload
  height?: number | null;
  bytes?: number | null;
  status: `${ResultStatus}`;
  createdAt: number;
  statusAt?: number | null; // when the status last changed (old images: null)
}

export type Platform = "instagram" | "facebook";
export enum PublicationStatus {
  DRAFT = "draft",
  SCHEDULED = "scheduled",
  PUBLISHING = "publishing",
  PUBLISHED = "published",
  FAILED = "failed",
}
export type PublishMode = "now" | "schedule" | "manual";
export enum PublicationFormat {
  PHOTO = "photo",
  REEL = "reel",
  STORY = "story",
  CAROUSEL = "carousel",
}

export interface PlatformResult {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

/** A post for her accounts: one image or a carousel. */
export interface Publication {
  id: string;
  resultIds: string[]; // image order
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export class DomainError extends Error {
  constructor(message: string, readonly code: "not_found" | "invalid" | "conflict" | "unavailable" = "invalid") {
    super(message);
  }
}

/** Gemini (or another provider) has no quota left for now; the work stays for later. */
export class QuotaExhausted extends Error {}

export const engagementOf = (likes: number | null, comments: number) => (likes ?? 0) + 3 * comments;

export const sourceId = (kind: SourceKind, name: string) => `${kind}:${normalizeName(kind, name)}`;

export function normalizeName(kind: SourceKind, raw: string): string {
  let s = raw.trim();
  const url = s.match(/instagram\.com\/(?:explore\/tags\/)?([^/?#]+)/i);
  if (url) s = url[1];
  s = s.replace(/^[@#]/, "").toLowerCase();
  return kind === "hashtag" ? s.replace(/[^\p{L}\p{N}_]/gu, "") : s.replace(/[^a-z0-9._]/g, "");
}

/** The picture to show or send to AI for a media item (videos: their cover image). */
/** Largest Flow upload, image or video (Workers KV keeps 25 MB per value). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Upload types and the file extension each is saved with. Flow videos are MP4; MOV is what phones export. */
export const UPLOAD_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov",
};
export const isVideoFile = (key: string) => /\.(mp4|mov)$/i.test(key);
/** Content-Type of a stored media file, from its extension. */
export const contentTypeOf = (key: string) =>
  key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : key.endsWith(".mp4") ? "video/mp4"
    : key.endsWith(".mov") ? "video/quicktime" : "image/jpeg";

export const imageUrlOf = (m: MediaItem | undefined) => (m ? (m.type === "VIDEO" ? m.thumbnailUrl : m.url ?? m.thumbnailUrl) : null);
