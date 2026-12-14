import type { RawPost } from "./raw-post";

export type PagedRawPosts = {
  data?: RawPost[];
  paging?: { next?: string; cursors?: { after?: string } };
};
