import type {
  Brief, Candidate, FlowResult, PostDraft, MediaItem, Platform, PlatformResult, Post, PromptKind, Publication, PublicationFormat, Snapshot, Source,
} from "./model";

// Ports: what the domain needs. Local (Node + SQLite + files) and later Cloudflare (D1 + R2) implement them.
// All async, so D1 fits without changing the domain.

export interface SourceRepo {
  list(): Promise<Source[]>;
  find(id: string): Promise<Source | null>;
  save(source: Source): Promise<void>;
  remove(id: string): Promise<void>;
  clearCursors(): Promise<void>;
}

export interface PostRepo {
  find(id: string): Promise<Post | null>;
  findMany(ids: string[]): Promise<Map<string, Post>>;
  /** Posts first seen after `since`, any status. */
  listSince(since: number): Promise<Post[]>;
  save(post: Post): Promise<void>;
  saveMany(posts: Post[]): Promise<void>;
  /** Records one fetched page and snapshots, preserving existing workflow state. Returns the number of new posts. */
  recordFetchedPosts(posts: Post[]): Promise<number>;
  /** Saves counts; may drop older snapshots the ranking (scoring.ts perHour) can no longer use. */
  addSnapshot(s: Snapshot): Promise<void>;
  addSnapshots(snaps: Snapshot[]): Promise<void>;
  /** Snapshots of posts first seen after `since`, oldest first, by post id. */
  snapshotsSince(since: number): Promise<Map<string, Snapshot[]>>;
  /** Deletes old posts that were never picked, with their snapshots. Returns how many. */
  prune(olderThan: number): Promise<number>;
  /** Deletes posts still waiting in Trends (not picked, not skipped), of one source or all, with their snapshots. Returns how many. */
  clearNew(sourceId?: string): Promise<number>;
}

export interface CandidateRepo {
  find(id: string): Promise<Candidate | null>;
  list(): Promise<Candidate[]>;
  save(c: Candidate): Promise<void>;
}

export interface ResultRepo {
  find(id: string): Promise<FlowResult | null>;
  findMany(ids: string[]): Promise<Map<string, FlowResult>>;
  list(): Promise<FlowResult[]>;
  save(r: FlowResult): Promise<void>;
  remove(id: string): Promise<void>;
  removeMany(ids: string[]): Promise<void>;
}

export interface PublicationRepo {
  find(id: string): Promise<Publication | null>;
  list(): Promise<Publication[]>;
  save(p: Publication): Promise<void>;
  saveIfUnchanged(previous: Publication, next: Publication): Promise<boolean>;
  remove(id: string): Promise<void>;
}

/** A post as Meta returns it, before we track it. */
export interface FetchedPost {
  id: string;
  username: string | null;
  permalink: string;
  mediaType: Post["mediaType"];
  productType: string | null;
  caption: string;
  postedAt: number;
  media: MediaItem[];
  likes: number | null;
  comments: number;
}

/** One page of posts. next: bookmark for the following page, null when there is none. */
export interface FeedPage {
  posts: FetchedPost[];
  next: string | null;
}

export interface AccountProfile extends FeedPage {
  username: string;
  followers: number | null;
}

export interface TrendFeed {
  account(username: string, limit: number, after?: string | null): Promise<AccountProfile>;
  hashtag(tag: string, limit: number, after?: string | null): Promise<FeedPage>;
}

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

export interface  AiWriter {
  /** One call: the Flow brief and the post draft. kind "video": image(s) are Reel frames or cover, and the brief is for a short video. */
  brief(image: Uint8Array | Uint8Array[] | null, note: string, persona: string, kind?: PromptKind): Promise<{ brief: Brief; draft: PostDraft }>;
  /** Only when you ask for a new caption. */
  caption(brief: Brief | null, note: string, persona: string): Promise<PostDraft>;
}

export interface PersonaInfo {
  profile(): Promise<string>;
  characterName(): Promise<string | null>;
}

export interface PublishRequest {
  format: PublicationFormat;
  media: { url: string; kind: "image" | "video" }[];
  caption: string;
  altText: string;
  locationId: string | null;
  collaborators: string[];
}

export interface Publisher {
  readonly platform: Platform;
  publish(req: PublishRequest): Promise<PlatformResult>;
}

export interface Clock {
  now(): number;
}

export type LogLevel = "info" | "warn" | "error";
/** App log. Where lines end up (console, a file, the database, Cloudflare Workers Logs) is decided by the runtime. */
export interface Logger {
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
}
export type Log = Logger;
/** Logs nothing (tests, one-off calls). */
export const quietLog: Logger = { info() {}, warn() {}, error() {} };

/** Numbers Instagram gives for one of her posts. null = not given for this post type / API version. */
export interface MediaMetrics {
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
}

/** Reads insights of her own posts. */
export interface InsightsFeed {
  metrics(mediaId: string): Promise<MediaMetrics>;
  /** Finds the media id of a post she made by hand, from its permalink. */
  findMediaId(permalink: string): Promise<string | null>;
}

export interface MetricsRow extends MediaMetrics {
  publicationId: string;
  at: number;
  mediaId: string | null;
  error: string | null;
}

export interface MetricsRepo {
  add(row: MetricsRow): Promise<void>;
  list(): Promise<MetricsRow[]>;
}

export interface SourceStatsRepo {
  add(sourceId: string, at: number, followers: number): Promise<void>;
  /** Deletes readings before `before`, except the newest such one per source. */
  prune(before: number): Promise<void>;
  /** For each source: the newest count and the count about 7 days earlier (or the oldest one). */
  growth(since: number): Promise<{ sourceId: string; followers: number; before: number | null; beforeAt: number | null }[]>;
}

/** Small key/value store (login, app settings, persona). */
export interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys that start with prefix, in one read. */
  list(prefix: string): Promise<Record<string, string>>;
}
