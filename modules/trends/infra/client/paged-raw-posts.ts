import type { RawPost } from "./raw-post";

export interface PagedRawPosts {
  data?: RawPost[];
  paging?: { next?: string; cursors?: { after?: string } };
}
