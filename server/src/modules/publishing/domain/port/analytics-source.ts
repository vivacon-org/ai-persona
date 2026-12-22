import type {
  AnalyticsPage,
  AnalyticsPost,
  DailyActivity,
} from "@/modules/publishing/domain/valueobject/analytics-post";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";

/** The posts of one connected account on one network, with their numbers. A plugin provides one per network. */
export interface AnalyticsSource {
  readonly platform: Platform;
  readonly name: string;
  /** Whether an account is connected (no call to the network). */
  ready(): Promise<boolean>;
  page(cursor: string | undefined): Promise<AnalyticsPage>;
  /** Numbers per day, for networks that report them. */
  daily?(posts: AnalyticsPost[], now: number): Promise<Map<string, DailyActivity[]>>;
}
