import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { makeApp } from "../app/app";
import { makeContainer } from "../app/container";
import type { FetchProgress, FetchSummary } from "../modules/trends";

// Local server: API + built web client, bound to this Mac only.
// Background jobs: fetch due sources (accounts hourly, hashtags every 3 h by default), publish scheduled posts every minute.
const c = await makeContainer();

const log = c.log; // console + ~/ai-persona/logs/app-<day>.log + database (Settings → Logs)

let fetching: Promise<FetchSummary> | null = null;
let progress: (FetchProgress & { running: boolean; startedAt: number; summary: FetchSummary | null }) = {
  running: false, done: 0, total: 0, startedAt: 0, summary: null,
};
function fetchTrends(only?: string[]) {
  if (!fetching) progress = { running: true, done: 0, total: 0, startedAt: Date.now(), summary: null };
  fetching ??= c.trendFetchService
    .fetchAll(log, (p) => (progress = { ...progress, ...p }), only)
    .then((s) => {
      log.info(`Trends: ${s.posts} posts (${s.newPosts} new) from ${s.sources} sources, ${s.errors.length} errors`);
      for (const e of s.errors) log.warn(`${e.source}: ${e.error}`, { source: e.source });
      progress = { ...progress, summary: s };
      return s;
    })
    .finally(() => {
      fetching = null;
      progress = { ...progress, running: false };
    });
  return fetching;
}

// The button starts the fetch and returns at once; the page follows /api/trends/progress.
const app = makeApp(c, {
  onFetch: async (ids) => {
    fetchTrends(ids).catch((e) => log.error(`Fetch failed: ${e.message}`));
    return { started: true };
  },
  fetchProgress: () => progress,
});
const dist = join(import.meta.dirname, "../../../client/dist");
if (existsSync(dist)) {
  app.use("/*", serveStatic({ root: dist }));
  app.get("*", serveStatic({ path: join(dist, "index.html") }));
}

serve({ fetch: app.fetch, port: c.config.port, hostname: "127.0.0.1" }, () =>
  log.info(`AI Persona web: http://localhost:${c.config.port}`));

// LOCAL_JOBS=off in .env: this server only answers the page (and its buttons). Use it when Cloudflare is the live copy,
// so the two never both publish a scheduled post, fetch trends or spend Meta/Gemini quota on their own.
if (!c.config.localJobs) log.warn("Background jobs are OFF (LOCAL_JOBS=off): no auto-fetch, no scheduled publishing, no insights or cleanup");
else startJobs();

function startJobs() {
  // Every 10 minutes: fetch the sources that are due (timing from Settings; "Off" kinds are never due).
  const due = async () => {
    if (fetching) return;
    const busy = c.meta.usage >= 75;
    if (busy) log.warn(`Meta usage ${c.meta.usage}%: this round reads accounts only`);
    const ids = await c.trendFetchService.fetchPlan("due", busy);
    if (ids.length) await fetchTrends(ids).catch((e) => log.error(`Fetch failed: ${e.message}`));
  };
  setTimeout(due, 5_000);
  setInterval(due, 10 * 60_000);
  // Hourly: insights of her posts (1 h, 1 day, 3 days, 7 days after posting), then housekeeping (old posts, discarded images, old logs).
  const hourly = async () => {
    await c.insightsService.collectMetrics(log).catch((e) => log.error(`Insights: ${e.message}`));
    await c.housekeeping().catch((e) => log.error(`Housekeeping: ${e.message}`));
  };
  setTimeout(hourly, 60_000);
  setInterval(hourly, 60 * 60_000);
  setInterval(() => c.publishingService.publishDue(log).catch((e) => log.error(`Scheduler: ${e.message}`)), 60_000);
}
