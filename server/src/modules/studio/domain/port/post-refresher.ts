import type { Post } from "@/modules/trends";

/** Gets fresh image links for a post (TrendFetcher does it). */
export interface PostRefresher {
  refreshPost(postId: string): Promise<Post | null>;
}
