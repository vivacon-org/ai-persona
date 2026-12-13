import type { AccountProfile } from "../valueobject/account-profile";
import type { FeedPage } from "../valueobject/feed-page";

export interface TrendFeed {
  account(username: string, limit: number, after?: string | null): Promise<AccountProfile>;
  hashtag(tag: string, limit: number, after?: string | null): Promise<FeedPage>;
}
