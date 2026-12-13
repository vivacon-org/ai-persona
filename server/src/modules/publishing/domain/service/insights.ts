import { PublicationFormat } from "../valueobject/publication-format";
import { PublicationStatus } from "../valueobject/publication-status";
import { quietLog, type Log } from "../../../shared/domain/port/logger";
import type { Clock } from "../../../shared/domain/port/clock";
import type { InsightsFeed } from "../port/insights-feed";
import type { MetricsRepo } from "../port/metrics-repo";
import type { MetricsRow } from "../valueobject/metrics-row";
import type { PublicationRepo } from "../port/publication-repo";

/** Numbers of her published posts (reach, likes, saves…), read a few times after posting. */
export class InsightsService {
  constructor(
    private publicationRepo: PublicationRepo,
    private insights: InsightsFeed,
    private metricsRepo: MetricsRepo,
    private clock: Clock,
  ) {}

  /** Hours after posting when the numbers are read: early signal, day 1, day 3, week 1. */
  static readonly METRIC_CHECKS = [1, 24, 72, 168];

  /** IDs of published Instagram posts that reached their next check time. */
  async dueIds(): Promise<string[]> {
    const now = this.clock.now();
    const rows = await this.metricsRepo.list();
    const ids: string[] = [];
    for (const p of await this.publicationRepo.list()) {
      if (p.status !== PublicationStatus.PUBLISHED || p.format === PublicationFormat.STORY || !p.publishedAt || !p.platforms.includes("instagram")) continue;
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
    const p = await this.publicationRepo.find(publicationId);
    if (!p || p.status !== PublicationStatus.PUBLISHED || p.format === PublicationFormat.STORY || !p.publishedAt || !p.platforms.includes("instagram")) return false;
    const now = this.clock.now();
    const mine = (await this.metricsRepo.list()).filter((r) => r.publicationId === p.id);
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
    await this.metricsRepo.add(row);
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
    return this.metricsRepo.list();
  }
}
