export type AnalyticsPlatform = "instagram" | "facebook" | "youtube";
export type AnalyticsMetric = "likes" | "comments" | "shares" | "reactions" | "views" | "reach" | "saved";
export type AnalyticsCounts = Partial<Record<AnalyticsMetric, number>>;
export type AnalyticsReading = { at: number; counts: AnalyticsCounts };
export type AnalyticsPost = {
  id: string;
  title: string;
  publishedAt: number | null;
  url: string | null;
  thumbnail: string | null;
  counts: AnalyticsCounts;
};
export type AnalyticsPage = { posts: AnalyticsPost[]; next: string | null };
export type AnalyticsView = { posts: (AnalyticsPost & { history: AnalyticsReading[] })[]; next: string | null };
