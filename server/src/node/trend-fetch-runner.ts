import type { Log } from "@/modules/shared/domain/port/logger";
import type { FetchProgress, FetchSummary } from "@/modules/trends";
import type { Container } from "@/app/container";

export type TrendFetchState = FetchProgress & { running: boolean; startedAt: number; summary: FetchSummary | null };

/** Runs at most one trend fetch at a time (button or background job) and keeps its progress for /api/trends/progress. */
export class TrendFetchRunner {
  private fetching: Promise<FetchSummary> | null = null;
  private state: TrendFetchState = { running: false, done: 0, total: 0, startedAt: 0, summary: null };

  constructor(
    private readonly trendFetchService: Container["trendFetchService"],
    private readonly log: Log,
  ) {}

  get running(): boolean {
    return this.fetching !== null;
  }

  progress(): TrendFetchState {
    return this.state;
  }

  /** The fetch in flight, or null. Shutdown waits for it. */
  current(): Promise<FetchSummary> | null {
    return this.fetching;
  }

  /** Starts a fetch of `only` (all sources when omitted), or joins the one already running. */
  fetch(only?: string[]): Promise<FetchSummary> {
    if (this.fetching) return this.fetching;
    this.state = { running: true, done: 0, total: 0, startedAt: Date.now(), summary: null };
    const fetching: Promise<FetchSummary> = this.trendFetchService
      .fetchAll(this.log, (update) => (this.state = { ...this.state, ...update }), only)
      .then((summary) => {
        this.log.info(
          `Trends: ${summary.posts} posts (${summary.newPosts} new) from ${summary.sources} sources, ${summary.errors.length} errors`,
        );
        for (const fetchError of summary.errors)
          this.log.warn(`${fetchError.source}: ${fetchError.error}`, { source: fetchError.source });
        this.state = { ...this.state, summary };
        return summary;
      })
      .finally(() => {
        this.fetching = null;
        this.state = { ...this.state, running: false };
      });
    this.fetching = fetching;
    return fetching;
  }
}
