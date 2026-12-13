/** Numbers Instagram gives for one of her posts. null = not given for this post type / API version. */
export interface MediaMetrics {
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
}

/** Reads insights of her own posts. */
export interface InsightsFeed {
  metrics(mediaId: string): Promise<MediaMetrics>;
  /** Finds the media id of a post she made by hand, from its permalink. */
  findMediaId(permalink: string): Promise<string | null>;
}

export interface MetricsRow extends MediaMetrics {
  publicationId: string;
  at: number;
  mediaId: string | null;
  error: string | null;
}

export interface MetricsRepo {
  add(row: MetricsRow): Promise<void>;
  list(): Promise<MetricsRow[]>;
}
