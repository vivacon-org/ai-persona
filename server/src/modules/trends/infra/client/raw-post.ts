import type { RawMediaItem } from "./raw-media-item";

export interface RawPost {
  id: string | number;
  username?: string | null;
  permalink?: string | null;
  media_type?: string;
  media_product_type?: string | null;
  caption?: string | null;
  timestamp?: string | null;
  media_url?: string | null;
  thumbnail_url?: string | null;
  like_count?: number;
  comments_count?: number;
  children?: { data?: RawMediaItem[] };
}
