import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { AnalyticsRepo } from "@/modules/publishing/domain/port/analytics-repo";
import type { AnalyticsSource } from "@/modules/publishing/domain/port/analytics-source";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import {
  completeCounts,
  type AnalyticsCounts,
  type AnalyticsPage,
  type AnalyticsPost,
  type AnalyticsReading,
  type AnalyticsView,
  type DailyActivity,
} from "@/modules/publishing/domain/valueobject/analytics-post";

const DB_PAGE_SIZE: number = 12;

/** Posts and numbers of every connected network, saved so growth can be shown. */
export class AnalyticsService {
  constructor(
    private sources: readonly AnalyticsSource[],
    private snapshotsRepo: AnalyticsRepo,
    private clock: Clock,
    private retentionDays: number,
  ) {}

  offers(platform: string): boolean {
    return this.sources.some((source) => source.platform === platform);
  }

  /** The networks with a connected account. */
  async readyPlatforms(): Promise<Platform[]> {
    const ready: boolean[] = await Promise.all(this.sources.map((source) => source.ready().catch(() => false)));
    return this.sources.filter((_source, index) => ready[index]).map((source) => source.platform);
  }

  async page(platform: Platform, cursor: string | undefined, includeDaily = false): Promise<AnalyticsView> {
    const now: number = this.clock.now();
    const { posts, next }: AnalyticsPage = await this.savedPage(platform, cursor, now);
    const history: Map<string, AnalyticsReading[]> = await this.snapshotsRepo.history(
      platform,
      posts.map((post) => post.id),
      now - this.retentionDays * DAY,
    );
    let daily: Map<string, DailyActivity[]> = new Map();
    let historyError: string | undefined;
    const source: AnalyticsSource = this.source(platform);
    if (includeDaily && source.daily && posts.length && (await source.ready())) {
      try {
        daily = await source.daily(posts, now);
      } catch (error) {
        historyError = error instanceof Error ? error.message : "Could not load daily activity.";
      }
    }
    return {
      posts: posts.map((post) => {
        const byTime: Map<number, AnalyticsCounts> = new Map();
        for (const reading of history.get(post.id) ?? []) {
          byTime.set(reading.at, { ...byTime.get(reading.at), ...reading.counts });
        }
        const latest: AnalyticsCounts = {};
        const readings: AnalyticsReading[] = Array.from(byTime, ([at, counts]) => ({ at, counts })).sort(
          (a, b) => a.at - b.at,
        );
        for (const reading of readings) Object.assign(latest, reading.counts);
        return {
          ...post,
          counts: completeCounts({ ...latest, ...post.counts }),
          history: readings.map(({ at, counts }) => ({ at, counts: completeCounts(counts) })),
          daily: daily.get(post.id) ?? [],
        };
      }),
      next,
      ...(historyError ? { historyError } : {}),
    };
  }

  private async savedPage(platform: Platform, cursor: string | undefined, now: number): Promise<AnalyticsPage> {
    if (this.snapshotsRepo.listPage) {
      const parsed: number = Number(cursor);
      const offset: number = Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
      const result: { posts: AnalyticsPost[]; nextOffset: number | null } = await this.snapshotsRepo.listPage(
        platform,
        DB_PAGE_SIZE,
        offset,
      );
      return { posts: result.posts, next: result.nextOffset === null ? null : String(result.nextOffset) };
    }
    const { posts, next }: AnalyticsPage = await this.source(platform).page(cursor);
    await this.snapshotsRepo.record(platform, posts, now);
    return {
      posts: [...posts].sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id)),
      next: next === cursor ? null : next,
    };
  }

  async sync(platform: Platform, mode: "merge" | "replace" = "merge"): Promise<{ synced: number }> {
    const source: AnalyticsSource = this.source(platform);
    if (!(await source.ready()))
      throw new DomainError(`${source.name} is not connected. Connect it in Settings → Integrations.`, "unavailable");
    const { posts }: AnalyticsPage = await source.page(undefined);
    await this.snapshotsRepo.record(platform, posts, this.clock.now(), mode);
    return { synced: posts.length };
  }

  private source(platform: Platform): AnalyticsSource {
    const source: AnalyticsSource | undefined = this.sources.find((candidate) => candidate.platform === platform);
    if (!source) throw new DomainError("Unknown analytics platform.", "not_found");
    return source;
  }
}
