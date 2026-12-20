import type {
  AnalyticsPage,
  AnalyticsPlatform,
  AnalyticsPost,
  DailyActivity,
} from "@/modules/publishing/domain/valueobject/analytics-post";

export interface AnalyticsClient {
  daily(posts: AnalyticsPost[], now: number): Promise<Map<string, DailyActivity[]>>;
  page(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsPage>;
}
