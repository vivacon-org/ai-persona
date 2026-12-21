import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { InsightsFeed } from "@/modules/publishing/domain/port/insights-feed";
import type { MetricsRepo } from "@/modules/publishing/domain/port/metrics-repo";
import type { MetricsRow } from "@/modules/publishing/domain/valueobject/metrics-row";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { Publication, PlatformResult } from "@/modules/publishing/index";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** Numbers of her published posts (reach, likes, saves…), read a few times after posting. */
export class InsightsService {
  constructor(
    private publicationRepo: PublicationRepo,
    private insightsFeed: InsightsFeed,
    private metricsRepo: MetricsRepo,
    private clock: Clock,
  ) {}

  /** Hours after posting when the numbers are read: early signal, day 1, day 3, week 1. */
  static readonly METRIC_CHECKS: number[] = [1, 24, 72, 168];

  /** IDs of published Instagram posts that reached their next check time. */
  async dueIds(): Promise<string[]> {
    const now: number = this.clock.now();
    const rows: MetricsRow[] = await this.metricsRepo.list();
    const ids: string[] = [];
    for (const publication of await this.publicationRepo.list()) {
      if (
        publication.status !== PublicationStatus.PUBLISHED ||
        publication.format === PublicationFormat.STORY ||
        !publication.publishedAt ||
        !publication.platforms.includes("instagram")
      )
        continue;
      const lastAt: number = rows.filter((row) => row.publicationId === publication.id).at(-1)?.at ?? 0;
      const due: boolean = InsightsService.METRIC_CHECKS.some((hours) => {
        const checkAt: number = publication.publishedAt! + hours * 3_600_000;
        return checkAt <= now && checkAt > lastAt;
      });
      if (due) ids.push(publication.id);
    }
    return ids;
  }

  /** Collects metrics for one published Instagram post. Returns true if a reading was recorded. */
  async collectOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const publication: Publication | null = await this.publicationRepo.find(publicationId);
    if (
      !publication ||
      publication.status !== PublicationStatus.PUBLISHED ||
      publication.format === PublicationFormat.STORY ||
      !publication.publishedAt ||
      !publication.platforms.includes("instagram")
    )
      return false;
    const now: number = this.clock.now();
    const mine: MetricsRow[] = (await this.metricsRepo.list()).filter((row) => row.publicationId === publication.id);
    const ig: PlatformResult | undefined = publication.results.find((result) => result.platform === "instagram");
    let mediaId: string | null = mine.find((row) => row.mediaId)?.mediaId ?? ig?.id ?? null;
    const row: MetricsRow = {
      publicationId: publication.id,
      at: now,
      mediaId,
      reach: null,
      likes: null,
      comments: null,
      saved: null,
      shares: null,
      views: null,
      error: null,
    };
    try {
      if (!mediaId && ig?.permalink) mediaId = await this.insightsFeed.findMediaId(ig.permalink);
      if (!mediaId) throw new Error("Instagram link not known: add it with Mark as posted");
      Object.assign(row, await this.insightsFeed.metrics(mediaId), { mediaId });
    } catch (err) {
      row.error = errorMessage(err);
    }
    await this.metricsRepo.add(row);
    if (row.error) log.warn(`Insights for ${publication.id}: ${row.error}`, { publication: publication.id });
    else
      log.info(`Insights for ${publication.id}: reach ${row.reach}, likes ${row.likes}`, {
        publication: publication.id,
      });
    return true;
  }

  /** Reads the numbers of published Instagram posts that reached their next check time. Called by the hourly timer. */
  async collectMetrics(log: Log = quietLog): Promise<number> {
    let collected: number = 0;
    for (const id of await this.dueIds()) {
      if (await this.collectOne(id, log)) collected++;
    }
    return collected;
  }

  listMetrics(): Promise<MetricsRow[]> {
    return this.metricsRepo.list();
  }
}
