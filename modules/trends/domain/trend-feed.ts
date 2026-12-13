import type { MediaItem } from "../../shared/domain/media";
import type { Post } from "./post";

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
