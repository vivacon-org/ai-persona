import { DAY, type Clock } from "../../../shared/domain/port/clock";
import type { DashboardFeed } from "../port/dashboard-feed";
import type { DashboardSnapshotsRepo } from "../port/dashboard-snapshots-repo";
import type {
  DashboardCounts,
  DashboardPage,
  DashboardPlatform,
  DashboardReading,
  DashboardView,
} from "../valueobject/dashboard-post";

export class DashboardService {
  constructor(
    private dashboardFeed: DashboardFeed,
    private snapshotsRepo: DashboardSnapshotsRepo,
    private clock: Clock,
    private retentionDays: number,
  ) {}

  async page(platform: DashboardPlatform, cursor: string | undefined): Promise<DashboardView> {
    const { posts, next }: DashboardPage = await this.dashboardFeed.page(platform, cursor);
    const now: number = this.clock.now();
    await this.snapshotsRepo.record(platform, posts, now);
    const history: Map<string, DashboardReading[]> = await this.snapshotsRepo.history(
      platform,
      posts.map((post) => post.id),
      now - this.retentionDays * DAY,
    );
    return {
      posts: [...posts]
        .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id))
        .map((post) => {
          const byTime: Map<number, DashboardCounts> = new Map();
          for (const reading of history.get(post.id) ?? []) {
            byTime.set(reading.at, { ...byTime.get(reading.at), ...reading.counts });
          }
          return {
            ...post,
            history: Array.from(byTime, ([at, counts]) => ({ at, counts })).sort((a, b) => a.at - b.at),
          };
        }),
      next: next === cursor ? null : next,
    };
  }
}
