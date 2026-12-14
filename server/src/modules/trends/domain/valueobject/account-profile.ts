import type { FeedPage } from "./feed-page";

export type AccountProfile = FeedPage & {
  username: string;
  followers: number | null;
};
