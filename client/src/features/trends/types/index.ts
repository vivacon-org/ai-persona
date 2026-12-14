import type { MediaItem, MediaType } from "@/shared/types";

export type SourceKind = "account" | "hashtag";

export type Source = {
  id: string;
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null;
};

export type PostStatus = "new" | "picked" | "skipped";

export type Post = {
  id: string;
  sourceId: string;
  username: string | null;
  permalink: string;
  mediaType: MediaType;
  productType: string | null;
  caption: string;
  postedAt: number;
  media: MediaItem[];
  likes: number | null;
  comments: number;
  firstSeenAt: number;
  lastSeenAt: number;
  status: PostStatus;
};

export type RankedPost = Post & {
  perHour: number;
  usual: number;
  boost: number;
};
