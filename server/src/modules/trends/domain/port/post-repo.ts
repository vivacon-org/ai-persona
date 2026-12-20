import type { Post } from "@/modules/trends/domain/entity/post";
import type { Snapshot } from "@/modules/trends/domain/valueobject/snapshot";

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
