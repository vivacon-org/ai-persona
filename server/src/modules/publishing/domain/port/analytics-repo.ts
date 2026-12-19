import type { AnalyticsPlatform, AnalyticsPost, AnalyticsReading } from "../valueobject/analytics-post";

export interface AnalyticsRepo {
  record(platform: AnalyticsPlatform, posts: AnalyticsPost[], now: number): Promise<void>;
  history(platform: AnalyticsPlatform, ids: string[], since: number): Promise<Map<string, AnalyticsReading[]>>;
  listPage?(
    platform: AnalyticsPlatform,
    since: number,
    limit: number,
    offset: number,
  ): Promise<{ posts: (AnalyticsPost & { history: AnalyticsReading[] })[]; nextOffset: number | null }>;
}
