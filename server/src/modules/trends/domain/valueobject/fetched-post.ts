import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import type { Post } from "@/modules/trends/domain/entity/post";

/** A post as Meta returns it, before we track it. */
export type FetchedPost = {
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
};
