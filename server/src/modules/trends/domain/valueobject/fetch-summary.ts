export type FetchSummary = {
  sources: number;
  posts: number;
  newPosts: number;
  errors: { source: string; error: string }[];
  pruned: number;
};
