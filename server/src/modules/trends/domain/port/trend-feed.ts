import type { AccountProfile } from "@/modules/trends/domain/valueobject/account-profile";
import type { FeedPage } from "@/modules/trends/domain/valueobject/feed-page";

export interface TrendFeed {
  account(username: string, limit: number, after?: string | null): Promise<AccountProfile>;
  hashtag(tag: string, limit: number, after?: string | null): Promise<FeedPage>;
}
