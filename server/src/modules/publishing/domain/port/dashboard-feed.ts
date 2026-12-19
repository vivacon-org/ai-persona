import type { DashboardPage, DashboardPlatform } from "../valueobject/dashboard-post";

export interface DashboardFeed {
  page(platform: DashboardPlatform, cursor: string | undefined): Promise<DashboardPage>;
}
