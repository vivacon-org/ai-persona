import type { FetchedPost } from "./fetched-post";

/** One page of posts. next: bookmark for the following page, null when there is none. */
export interface FeedPage {
  posts: FetchedPost[];
  next: string | null;
}
