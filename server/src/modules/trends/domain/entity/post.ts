import type { MediaItem, MediaType } from "@/modules/shared/domain/valueobject/media-item";
import type { PostStatus } from "@/modules/trends/domain/valueobject/post-status";

export type Post = {
  id: string; // Instagram media id
  sourceId: string;
  username: string | null;
  permalink: string;
  mediaType: MediaType;
  productType: string | null; // FEED, REELS, ...
  caption: string;
  postedAt: number;
  media: MediaItem[];
  likes: number | null; // null when the account hides likes
  comments: number;
  firstSeenAt: number;
  lastSeenAt: number;
  status: `${PostStatus}`;
};

export const engagementOf: (likes: number | null, comments: number) => number = (
  likes: number | null,
  comments: number,
): number => (likes ?? 0) + 3 * comments;
