import type { FeedPage } from "./feed-page";

export interface AccountProfile extends FeedPage {
  username: string;
  followers: number | null;
}
