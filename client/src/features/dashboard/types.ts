export type Platform = "instagram" | "facebook" | "youtube" | "tiktok";
export type Metric = "likes" | "comments" | "reactions" | "shares" | "views" | "reach" | "saved";
export type Counts = Partial<Record<Metric, number>>;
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
};
export type DashboardPage = { posts: Post[]; next: string | null };
