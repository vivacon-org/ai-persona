import type { Container, Platform } from "@/app/container";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { BackgroundJobs } from "./background-jobs";
import type { TenantFetchRunners } from "./tenant-fetch-runners";

const META_BUSY_PERCENT: number = 75;

/**
 * The local background jobs, for every tenant in turn: fetch due sources every 10 minutes, insights + analytics + inbox +
 * housekeeping hourly, publish scheduled posts every minute (only tenants with a post due).
 */
export function scheduleLocalJobs(platform: Platform, jobs: BackgroundJobs, runners: TenantFetchRunners): void {
  const log: Platform["log"] = platform.log;

  /** Runs one step for each tenant; a failing tenant never stops the others. */
  async function eachTenant(ids: string[], name: string, step: (container: Container) => Promise<void>) {
    for (const tenantId of ids) {
      try {
        await step(await platform.tenantContainer(tenantId));
      } catch (error) {
        log.error(`${name}: ${errorMessage(error)}`, { tenant: tenantId });
      }
    }
  }

  // Every 10 minutes: fetch the sources that are due (timing from Settings; "Off" kinds are never due).
  const due: () => Promise<void> = async () =>
    eachTenant(await platform.tenantIds(), "Fetch plan", async (container) => {
      const runner = runners.for(container);
      if (runner.running || !container.metaClient.configured) return;
      const busy: boolean = container.metaClient.usage >= META_BUSY_PERCENT;
      if (busy) container.log.warn(`Meta usage ${container.metaClient.usage}%: this round reads accounts only`);
      const ids: string[] = await container.trendFetchService.fetchPlan("due", busy);
      if (ids.length)
        await runner.fetch(ids).catch((error: Error) => container.log.error(`Fetch failed: ${error.message}`));
    });
  jobs.once("Fetch plan", 5_000, due);
  jobs.every("Fetch plan", 10 * 60_000, due);

  // Hourly: insights of her posts (1 h, 1 day, 3 days, 7 days after posting), then housekeeping (old posts, discarded images, old logs).
  const hourly: () => Promise<void> = async () => {
    await eachTenant(await platform.tenantIds(), "Hourly", async (container) => {
      const tenantLog: Container["log"] = container.log;
      await container.insightsService
        .collectMetrics(tenantLog)
        .catch((error: Error) => tenantLog.error(`Insights: ${error.message}`));
      for (const platformName of await container.scheduledAnalytics()) {
        await container.analyticsService
          .sync(platformName)
          .catch((error: Error) => tenantLog.warn(`Analytics ${platformName}: ${error.message}`));
      }
      await container.inboxService.sync(tenantLog).catch((error: Error) => tenantLog.warn(`Inbox: ${error.message}`));
      await container.refreshConnections().catch((error: Error) => tenantLog.warn(`Connections: ${error.message}`));
      await container.housekeeping().catch((error: Error) => tenantLog.error(`Housekeeping: ${error.message}`));
    });
    await platform.housekeeping().catch((error: Error) => log.error(`Housekeeping: ${error.message}`));
  };
  jobs.once("Hourly", 60_000, hourly);
  jobs.every("Hourly", 60 * 60_000, hourly);

  // Every minute, one index lookup across tenants; only tenants with a post due (or stuck) build their container.
  jobs.every("Scheduler", 60_000, async () => {
    await eachTenant(await platform.tenantsWithDuePublications(), "Scheduler", async (container) => {
      await container.publishingService.publishDue(container.log);
    });
  });
}
