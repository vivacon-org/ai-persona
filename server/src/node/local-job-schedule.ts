import type { Container } from "@/app/container";
import type { BackgroundJobs } from "./background-jobs";
import type { TrendFetchRunner } from "./trend-fetch-runner";

const META_BUSY_PERCENT: number = 75;

/**
 * The local background jobs: fetch due sources every 10 minutes, insights + analytics + housekeeping hourly,
 * publish scheduled posts every minute.
 */
export function scheduleLocalJobs(
  container: Container,
  jobs: BackgroundJobs,
  trendFetchRunner: TrendFetchRunner,
): void {
  const log: Container["log"] = container.log;

  // Every 10 minutes: fetch the sources that are due (timing from Settings; "Off" kinds are never due).
  const due: () => Promise<void> = async () => {
    if (trendFetchRunner.running) return;
    const busy: boolean = container.metaClient.usage >= META_BUSY_PERCENT;
    if (busy) log.warn(`Meta usage ${container.metaClient.usage}%: this round reads accounts only`);
    const ids: string[] = await container.trendFetchService.fetchPlan("due", busy);
    if (ids.length)
      await trendFetchRunner.fetch(ids).catch((error: Error) => log.error(`Fetch failed: ${error.message}`));
  };
  jobs.once("Fetch plan", 5_000, due);
  jobs.every("Fetch plan", 10 * 60_000, due);

  // Hourly: insights of her posts (1 h, 1 day, 3 days, 7 days after posting), then housekeeping (old posts, discarded images, old logs).
  const hourly: () => Promise<void> = async () => {
    await container.insightsService
      .collectMetrics(log)
      .catch((error: Error) => log.error(`Insights: ${error.message}`));
    for (const platform of await container.scheduledAnalytics()) {
      await container.analyticsService
        .sync(platform)
        .catch((error: Error) => log.warn(`Analytics ${platform}: ${error.message}`));
    }
    await container.housekeeping().catch((error: Error) => log.error(`Housekeeping: ${error.message}`));
  };
  jobs.once("Hourly", 60_000, hourly);
  jobs.every("Hourly", 60 * 60_000, hourly);

  jobs.every("Scheduler", 60_000, async () => {
    await container.publishingService.publishDue(log);
  });
}
