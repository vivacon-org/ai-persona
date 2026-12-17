import type { DashboardPlatform, DashboardPost, DashboardReading } from "../valueobject/dashboard-post";

export interface DashboardSnapshotsRepo {
  record(platform: DashboardPlatform, posts: DashboardPost[], now: number): Promise<void>;
  history(platform: DashboardPlatform, ids: string[], since: number): Promise<Map<string, DashboardReading[]>>;
}
