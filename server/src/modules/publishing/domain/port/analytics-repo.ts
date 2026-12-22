import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { AnalyticsPost, AnalyticsReading } from "@/modules/publishing/domain/valueobject/analytics-post";

export interface AnalyticsRepo {
  record(platform: Platform, posts: AnalyticsPost[], now: number, mode?: "merge" | "replace"): Promise<void>;
  history(platform: Platform, ids: string[], since: number): Promise<Map<string, AnalyticsReading[]>>;
  listPage?(
    platform: Platform,
    limit: number,
    offset: number,
  ): Promise<{ posts: AnalyticsPost[]; nextOffset: number | null }>;
}
