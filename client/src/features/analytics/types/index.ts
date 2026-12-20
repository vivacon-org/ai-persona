export type Platform = "instagram" | "facebook" | "youtube" | "tiktok";
export type Metric = "likes" | "comments" | "reactions" | "shares" | "views" | "reach" | "saved";
export type Counts = Record<Metric, number | null>;
export type Reading = { at: number; counts: Counts };
export type MetricReading = { at: number; value: number };
export type Post = {
  id: string;
  title: string;
  publishedAt: number | null;
  url: string | null;
  thumbnail: string | null;
  counts: Counts;
  history: Reading[];
  daily: { date: string; counts: Counts }[];
};
export type AnalyticsPage = { posts: Post[]; next: string | null; historyError?: string };
