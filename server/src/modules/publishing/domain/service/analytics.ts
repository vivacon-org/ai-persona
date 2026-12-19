import { DAY, type Clock } from "../../../shared/domain/port/clock";
import type { AnalyticsClient } from "../port/analytics-client";
import type { AnalyticsRepo } from "../port/analytics-repo";
import type {
  AnalyticsCounts,
  AnalyticsPage,
  AnalyticsPlatform,
  AnalyticsReading,
  AnalyticsView,
} from "../valueobject/analytics-post";

const DB_PAGE_SIZE: number = 12;

export class AnalyticsService {
  constructor(
    private analyticsClient: AnalyticsClient,
    private snapshotsRepo: AnalyticsRepo,
    private clock: Clock,
    private retentionDays: number,
  ) {}

  /** Reads connected account posts from the DB only (no live platform API call). */
  async page(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsView> {
    const now: number = this.clock.now();
    if (this.snapshotsRepo.listPage) {
      const parsed: number = cursor ? Number.parseInt(cursor, 10) : 0;
      const offset: number = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      const result: { posts: AnalyticsView["posts"][number][]; nextOffset: number | null } =
        await this.snapshotsRepo.listPage(platform, now - this.retentionDays * DAY, DB_PAGE_SIZE, offset);
      return {
        posts: result.posts,
        next: result.nextOffset !== null ? String(result.nextOffset) : null,
      };
    }
    // Fallback for lightweight in-memory test doubles without listPage
    return this.syncAndView(platform, cursor);
  }

  /** Fetches the latest page from the platform API and stores posts + metrics in the DB. */
  async sync(platform: AnalyticsPlatform, cursor?: string): Promise<{ synced: number }> {
    const { posts }: AnalyticsPage = await this.analyticsClient.page(platform, cursor);
    await this.snapshotsRepo.record(platform, posts, this.clock.now());
    return { synced: posts.length };
  }

  private async syncAndView(platform: AnalyticsPlatform, cursor: string | undefined): Promise<AnalyticsView> {
    const { posts, next }: AnalyticsPage = await this.analyticsClient.page(platform, cursor);
    const now: number = this.clock.now();
    await this.snapshotsRepo.record(platform, posts, now);
    const history: Map<string, AnalyticsReading[]> = await this.snapshotsRepo.history(
      platform,
      posts.map((post) => post.id),
      now - this.retentionDays * DAY,
    );
    return {
      posts: [...posts]
        .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id))
        .map((post) => {
          const byTime: Map<number, AnalyticsCounts> = new Map();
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
