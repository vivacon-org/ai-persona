import type { MediaItem, MediaType } from "../../shared/domain/media";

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

export const engagementOf = (likes: number | null, comments: number): number => (likes ?? 0) + 3 * comments;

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
