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
    private insightsFeeds: readonly InsightsFeed[],
    private metricsRepo: MetricsRepo,
    private clock: Clock,
  ) {}

  /** Hours after posting when the numbers are read: early signal, day 1, day 3, week 1. */
  static readonly METRIC_CHECKS: number[] = [1, 24, 72, 168];

  /** IDs of published posts that reached their next check time on a connected network. */
  async dueIds(): Promise<string[]> {
    const now: number = this.clock.now();
    const feeds: InsightsFeed[] = await this.readyFeeds();
    if (!feeds.length) return [];
    const rows: MetricsRow[] = await this.metricsRepo.list();
    const ids: string[] = [];
    for (const publication of await this.publicationRepo.list()) {
      if (
        publication.status !== PublicationStatus.PUBLISHED ||
        publication.format === PublicationFormat.STORY ||
        !publication.publishedAt
      )
        continue;
      if (this.dueFeeds(publication, feeds, rows, now).length) ids.push(publication.id);
    }
    return ids;
  }

  /** Reads one published post's numbers on every connected network. Returns true if a reading was recorded. */
  async collectOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const publication: Publication | null = await this.publicationRepo.find(publicationId);
    if (
      !publication ||
      publication.status !== PublicationStatus.PUBLISHED ||
      publication.format === PublicationFormat.STORY ||
      !publication.publishedAt
    )
      return false;
    const feeds: InsightsFeed[] = (await this.readyFeeds()).filter((feed) =>
      publication.platforms.includes(feed.platform),
    );
    if (!feeds.length) return false;
    const rows: MetricsRow[] = await this.metricsRepo.list();
    // Networks that are due; asked for by hand (none due), all of them.
    const due: InsightsFeed[] = this.dueFeeds(publication, feeds, rows, this.clock.now());
    for (const feed of due.length ? due : feeds) await this.collect(publication, feed, rows, log);
    return true;
  }

  private async collect(publication: Publication, feed: InsightsFeed, rows: MetricsRow[], log: Log): Promise<void> {
    const result: PlatformResult | undefined = publication.results.find((one) => one.platform === feed.platform);
    const known: MetricsRow | undefined = rows.find(
      (row) => row.publicationId === publication.id && row.platform === feed.platform && row.mediaId,
    );
    let mediaId: string | null = known?.mediaId ?? result?.id ?? null;
    const row: MetricsRow = {
      publicationId: publication.id,
      platform: feed.platform,
      at: this.clock.now(),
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
      if (!mediaId && result?.permalink) mediaId = await feed.findMediaId(result.permalink);
      if (!mediaId) throw new Error(`${feed.name} link not known: add it with Mark as posted`);
      Object.assign(row, await feed.metrics(mediaId), { mediaId });
    } catch (err) {
      row.error = errorMessage(err);
    }
    await this.metricsRepo.add(row);
    if (row.error)
      log.warn(`${feed.name} insights for ${publication.id}: ${row.error}`, { publication: publication.id });
    else
      log.info(`${feed.name} insights for ${publication.id}: reach ${row.reach}, likes ${row.likes}`, {
        publication: publication.id,
      });
  }

  private async readyFeeds(): Promise<InsightsFeed[]> {
    const ready: boolean[] = await Promise.all(this.insightsFeeds.map((feed) => feed.ready().catch(() => false)));
    return this.insightsFeeds.filter((_feed, index) => ready[index]);
  }

  private dueFeeds(publication: Publication, feeds: InsightsFeed[], rows: MetricsRow[], now: number): InsightsFeed[] {
    return feeds.filter((feed) => {
      if (!publication.platforms.includes(feed.platform)) return false;
      const lastAt: number =
        rows.filter((row) => row.publicationId === publication.id && row.platform === feed.platform).at(-1)?.at ?? 0;
      return InsightsService.METRIC_CHECKS.some((hours) => {
        const checkAt: number = (publication.publishedAt ?? now) + hours * 3_600_000;
        return checkAt <= now && checkAt > lastAt;
      });
    });
  }

  /** Reads the numbers of published posts that reached their next check time. Called by the hourly timer. */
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
