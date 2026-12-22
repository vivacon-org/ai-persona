import type { AccountProfile } from "@/modules/trends/domain/valueobject/account-profile";
import type { FeedPage } from "@/modules/trends/domain/valueobject/feed-page";

/** Reads other people's public posts, to spot what is trending. */
export interface TrendFeed {
  /** Whether a provider is connected (no call to it). */
  ready(): Promise<boolean>;
  /** The provider's limit is nearly used up: read accounts only, hashtags are the heavy calls. */
  busy(): Promise<boolean>;
  account(username: string, limit: number, after?: string | null): Promise<AccountProfile>;
  hashtag(tag: string, limit: number, after?: string | null): Promise<FeedPage>;
}
