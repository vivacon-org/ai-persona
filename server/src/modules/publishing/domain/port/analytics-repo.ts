import type {
  AnalyticsPlatform,
  AnalyticsPost,
  AnalyticsReading,
} from "@/modules/publishing/domain/valueobject/analytics-post";

export interface AnalyticsRepo {
  record(platform: AnalyticsPlatform, posts: AnalyticsPost[], now: number): Promise<void>;
  history(platform: AnalyticsPlatform, ids: string[], since: number): Promise<Map<string, AnalyticsReading[]>>;
  listPage?(
    platform: AnalyticsPlatform,
    limit: number,
    offset: number,
  ): Promise<{ posts: AnalyticsPost[]; nextOffset: number | null }>;
}
