import type { AnalyticsPage, AnalyticsPlatform } from "../valueobject/analytics-post";

export interface AnalyticsClient {
  page(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsPage>;
}
