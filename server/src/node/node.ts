import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { makeApp } from "../app/app";
import { makeContainer } from "../app/container";
import type { Log } from "../modules/shared/domain/port/logger";
import type { FetchProgress, FetchSummary } from "../modules/trends";

// Local server: API + built web client, bound to this Mac only.
// Background jobs: fetch due sources (accounts hourly, hashtags every 3 h by default), publish scheduled posts every minute.
const container: Awaited<ReturnType<typeof makeContainer>> = await makeContainer();

const log: Log = container.log; // console + ~/ai-persona/logs/app-<day>.log + database (Settings → Logs)

let fetching: Promise<FetchSummary> | null = null;
let progress: FetchProgress & { running: boolean; startedAt: number; summary: FetchSummary | null } = {
  running: false,
  done: 0,
  total: 0,
  startedAt: 0,
  summary: null,
};
function fetchTrends(only?: string[]) {
  if (!fetching) progress = { running: true, done: 0, total: 0, startedAt: Date.now(), summary: null };
  fetching ??= container.trendFetchService
    .fetchAll(log, (update) => (progress = { ...progress, ...update }), only)
    .then((summary) => {
      log.info(
        `Trends: ${summary.posts} posts (${summary.newPosts} new) from ${summary.sources} sources, ${summary.errors.length} errors`,
      );
      for (const fetchError of summary.errors)
        log.warn(`${fetchError.source}: ${fetchError.error}`, { source: fetchError.source });
      progress = { ...progress, summary };
      return summary;
    })
    .finally(() => {
      fetching = null;
      progress = { ...progress, running: false };
    });
  return fetching;
}

// The button starts the fetch and returns at once; the page follows /api/trends/progress.
const app: import("hono").Hono = makeApp(container, {
  onFetch: async (ids) => {
    fetchTrends(ids).catch((error) => log.error(`Fetch failed: ${error.message}`));
    return { started: true };
  },
  onAnalyticsRefresh: async (platform) => {
    container.analyticsService
      .sync(platform)
      .then((res) => log.info(`Analytics ${platform}: synced ${res.synced} posts`))
      .catch((error) => log.error(`Analytics ${platform} sync failed: ${(error as Error).message}`));
    return { started: true };
  },
  fetchProgress: () => progress,
});
const dist: string = join(import.meta.dirname, "../../../client/dist");
if (existsSync(dist)) {
  app.use("/*", serveStatic({ root: dist }));
  app.get("*", serveStatic({ path: join(dist, "index.html") }));
}

serve({ fetch: app.fetch, port: container.config.port, hostname: "127.0.0.1" }, () =>
  log.info(`AI Persona web: http://localhost:${container.config.port}`),
);

// LOCAL_JOBS=off in .env: this server only answers the page (and its buttons). Use it when Cloudflare is the live copy,
// so the two never both publish a scheduled post, fetch trends or spend Meta/Gemini quota on their own.
if (!container.config.localJobs)
  log.warn("Background jobs are OFF (LOCAL_JOBS=off): no auto-fetch, no scheduled publishing, no insights or cleanup");
else startJobs();

function startJobs() {
  // Every 10 minutes: fetch the sources that are due (timing from Settings; "Off" kinds are never due).
  const due: () => Promise<void> = async () => {
    if (fetching) return;
    const busy: boolean = container.metaClient.usage >= 75;
    if (busy) log.warn(`Meta usage ${container.metaClient.usage}%: this round reads accounts only`);
    const ids: string[] = await container.trendFetchService.fetchPlan("due", busy);
    if (ids.length) await fetchTrends(ids).catch((error) => log.error(`Fetch failed: ${error.message}`));
  };
  setTimeout(due, 5_000);
  setInterval(due, 10 * 60_000);
  // Hourly: insights of her posts (1 h, 1 day, 3 days, 7 days after posting), then housekeeping (old posts, discarded images, old logs).
  const hourly: () => Promise<void> = async () => {
    await container.insightsService.collectMetrics(log).catch((error) => log.error(`Insights: ${error.message}`));
    for (const platform of ["instagram", "facebook", "youtube"] as const) {
      await container.analyticsService
        .sync(platform)
        .catch((error) => log.warn(`Analytics ${platform}: ${(error as Error).message}`));
    }
    await container.housekeeping().catch((error) => log.error(`Housekeeping: ${error.message}`));
  };
  setTimeout(hourly, 60_000);
  setInterval(hourly, 60 * 60_000);
  setInterval(
    () => container.publishingService.publishDue(log).catch((error) => log.error(`Scheduler: ${error.message}`)),
    60_000,
  );
}
