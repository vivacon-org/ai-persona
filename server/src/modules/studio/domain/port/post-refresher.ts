import type { Post } from "../../../trends";

/** Gets fresh image links for a post (TrendFetcher does it). */
export interface PostRefresher {
  refreshPost(postId: string): Promise<Post | null>;
}
