import { PublicationStatus } from "../model";
import { quietLog, type Log } from "../ports";
import type { Clock, InsightsFeed, MetricsRepo, MetricsRow, PublicationRepo } from "../ports";

/** Numbers of her published posts (reach, likes, saves…), read a few times after posting. */
export class InsightsService {
  constructor(
    private publications: PublicationRepo,
    private insights: InsightsFeed,
    private metrics: MetricsRepo,
    private clock: Clock,
  ) {}

  /** Hours after posting when the numbers are read: early signal, day 1, day 3, week 1. */
  static readonly METRIC_CHECKS = [1, 24, 72, 168];

  /** IDs of published Instagram posts that reached their next check time. */
  async dueIds(): Promise<string[]> {
    const now = this.clock.now();
    const rows = await this.metrics.list();
    const ids: string[] = [];
    for (const p of await this.publications.list()) {
      if (p.status !== PublicationStatus.PUBLISHED || !p.publishedAt || !p.platforms.includes("instagram")) continue;
      const lastAt = rows.filter((r) => r.publicationId === p.id).at(-1)?.at ?? 0;
      const due = InsightsService.METRIC_CHECKS.some((h) => {
        const t = p.publishedAt! + h * 3_600_000;
        return t <= now && t > lastAt;
      });
      if (due) ids.push(p.id);
    }
    return ids;
  }

  /** Collects metrics for one published Instagram post. Returns true if a reading was recorded. */
  async collectOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const p = await this.publications.find(publicationId);
    if (!p || p.status !== PublicationStatus.PUBLISHED || !p.publishedAt || !p.platforms.includes("instagram")) return false;
    const now = this.clock.now();
    const mine = (await this.metrics.list()).filter((r) => r.publicationId === p.id);
    const ig = p.results.find((r) => r.platform === "instagram");
    let mediaId = mine.find((r) => r.mediaId)?.mediaId ?? ig?.id ?? null;
    const row: MetricsRow = {
      publicationId: p.id, at: now, mediaId, reach: null, likes: null, comments: null, saved: null, shares: null, views: null, error: null,
    };
    try {
      if (!mediaId && ig?.permalink) mediaId = await this.insights.findMediaId(ig.permalink);
      if (!mediaId) throw new Error("Instagram link not known: add it with Mark as posted");
      Object.assign(row, await this.insights.metrics(mediaId), { mediaId });
    } catch (e) {
      row.error = (e as Error).message;
    }
    await this.metrics.add(row);
    if (row.error) log.warn(`Insights for ${p.id}: ${row.error}`, { publication: p.id });
    else log.info(`Insights for ${p.id}: reach ${row.reach}, likes ${row.likes}`, { publication: p.id });
    return true;
  }

  /** Reads the numbers of published Instagram posts that reached their next check time. Called by the hourly timer. */
  async collectMetrics(log: Log = quietLog): Promise<number> {
    let n = 0;
    for (const id of await this.dueIds()) {
      if (await this.collectOne(id, log)) n++;
    }
    return n;
  }

  listMetrics() {
    return this.metrics.list();
  }
}
