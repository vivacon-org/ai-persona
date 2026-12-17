export type DashboardPlatform = "instagram" | "facebook" | "youtube";
export type DashboardMetric = "likes" | "comments" | "shares" | "reactions" | "views" | "reach" | "saved";
export type DashboardCounts = Partial<Record<DashboardMetric, number>>;
export type DashboardReading = { at: number; counts: DashboardCounts };
export type DashboardPost = {
  id: string;
  title: string;
  publishedAt: number | null;
  url: string | null;
  thumbnail: string | null;
  counts: DashboardCounts;
};
export type DashboardPage = { posts: DashboardPost[]; next: string | null };
export type DashboardView = { posts: (DashboardPost & { history: DashboardReading[] })[]; next: string | null };
