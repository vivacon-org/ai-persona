import type { Container, Platform } from "@/app/container";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { AutopilotRunner } from "./autopilot-runner";
import type { BackgroundJobs } from "./background-jobs";
import type { PersonaFetchRunners } from "./persona-fetch-runners";

/**
 * The local background jobs, for every persona in turn: fetch due sources every 10 minutes, insights + analytics + inbox +
 * housekeeping hourly, Autopilot hourly, publish scheduled posts every minute (only personas with a post due).
 */
export function scheduleLocalJobs(
  platform: Platform,
  jobs: BackgroundJobs,
  runners: PersonaFetchRunners,
  autopilot: AutopilotRunner,
): void {
  const log: Platform["log"] = platform.log;

  /** Runs one step for each persona; a failing persona never stops the others. */
  async function eachPersona(ids: string[], name: string, step: (container: Container) => Promise<void>) {
    for (const personaId of ids) {
      try {
        await step(await platform.personaContainer(personaId));
      } catch (error) {
        log.error(`${name}: ${errorMessage(error)}`, { persona: personaId });
      }
    }
  }

  // Every 10 minutes: fetch the sources that are due (timing from Settings; "Off" kinds are never due).
  const due: () => Promise<void> = async () =>
    eachPersona(await platform.personaIds(), "Fetch plan", async (container) => {
      const runner = runners.for(container);
      if (runner.running) return;
      const ids: string[] = await container.trendFetchService.fetchPlan("due", container.log);
      if (ids.length)
        await runner.fetch(ids).catch((error: Error) => container.log.error(`Fetch failed: ${error.message}`));
    });
  jobs.once("Fetch plan", 5_000, due);
  jobs.every("Fetch plan", 10 * 60_000, due);

  // Hourly: insights of her posts (1 h, 1 day, 3 days, 7 days after posting), then housekeeping (old posts, discarded images, old logs).
  const hourly: () => Promise<void> = async () => {
    await eachPersona(await platform.personaIds(), "Hourly", async (container) => {
      const personaLog: Container["log"] = container.log;
      await container.insightsService
        .collectMetrics(personaLog)
        .catch((error: Error) => personaLog.error(`Insights: ${error.message}`));
      for (const platformName of await container.analyticsService.readyPlatforms()) {
        await container.analyticsService
          .sync(platformName)
          .catch((error: Error) => personaLog.warn(`Analytics ${platformName}: ${error.message}`));
      }
      await container.inboxService.sync(personaLog).catch((error: Error) => personaLog.warn(`Inbox: ${error.message}`));
      await container.refreshConnections().catch((error: Error) => personaLog.warn(`Connections: ${error.message}`));
      await container.housekeeping().catch((error: Error) => personaLog.error(`Housekeeping: ${error.message}`));
    });
    await platform.housekeeping().catch((error: Error) => log.error(`Housekeeping: ${error.message}`));
  };
  jobs.once("Hourly", 60_000, hourly);
  jobs.every("Hourly", 60 * 60_000, hourly);

  // Hourly, on its own: a clip takes minutes, and the other hourly work must not wait for it.
  const makePosts: () => Promise<void> = async () =>
    eachPersona(await platform.personaIds(), "Autopilot", async (container) => {
      await container.tuningService.refresh();
      const runIds: string[] = await container.autopilotPlanService.plan();
      if (runIds.length) void autopilot.start(container, runIds);
    });
  jobs.once("Autopilot", 90_000, makePosts);
  jobs.every("Autopilot", 60 * 60_000, makePosts);

  // Every minute, one index lookup across personas; only personas with a post due (or stuck) build their container.
  jobs.every("Scheduler", 60_000, async () => {
    await eachPersona(await platform.personasWithDuePublications(), "Scheduler", async (container) => {
      await container.publishingService.publishDue(container.log);
    });
  });
}
