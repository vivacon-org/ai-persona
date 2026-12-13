/** Numbers Instagram gives for one of her posts. null = not given for this post type / API version. */
export interface MediaMetrics {
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
}
