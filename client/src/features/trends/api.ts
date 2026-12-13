import type { MediaItem, MediaType } from "@/shared/lib/media-item";

export type SourceKind = "account" | "hashtag";

export interface Source {
  id: string;
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null;
}

export type PostStatus = "new" | "picked" | "skipped";

export interface Post {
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
}

export interface RankedPost extends Post {
  perHour: number;
  usual: number;
  boost: number;
}
