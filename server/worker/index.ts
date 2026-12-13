import { makeApp } from "../app";
import { buildContainer, type Container } from "../build";
import { configFrom } from "../../modules/shared/infra/config/config";
import type { LogData } from "../../modules/shared/domain/valueobject/log-level";
import type { D1Database } from "../../modules/shared/infra/persistence/d1-database";
import { AppLogger } from "../../modules/shared/infra/logging/app-logger";
import { ConsoleSink } from "../../modules/shared/infra/logging/console-sink";
import { cloudflareMedia, cloudflareRuntime, type MediaBindings } from "./runtime";
import { servePublicMedia } from "./public-media";

// Cloudflare Worker: same API and web client as the Mac; only the runtime (worker/runtime.ts) differs.
// Cron "0 * * * *": one queue message per due source, insights, housekeeping. Cron "* * * * *": publish scheduled posts.
// Free plan: 10 ms CPU per call, 50 outside requests per call. Each source is its own queue message, so a fetch never adds up.

interface Env extends MediaBindings {
  DB: D1Database;
  FETCH_QUEUE: { sendBatch(messages: { body: QueueJob }[]): Promise<void> };
  ASSETS: { fetch(req: Request): Promise<Response> };
  [key: string]: string | D1Database | { sendBatch(messages: { body: QueueJob }[]): Promise<void> } | { fetch(req: Request): Promise<Response> } | MediaBindings[keyof MediaBindings];
}
interface Ctx {
  waitUntil(p: Promise<void>): void;
}

let ready: Promise<Container> | null = null;
function container(env: Env, origin?: string): Promise<Container> {
  ready ??= (async () => {
    const vars = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    // Set PUBLIC_BASE_URL: a cron can start the Worker before any request, and then there is no origin to use.
    const base = vars.PUBLIC_BASE_URL || origin || "";
    const config = configFrom({ ...vars, PUBLIC_MEDIA_BASE_URL: base ? base.replace(/\/$/, "") + "/pub" : "" });
    // Secrets are injected at runtime (npm run cf:secrets): APP_SECRET, META_ACCESS_TOKEN, GEMINI_API_KEY.
    const c = buildContainer(config, await cloudflareRuntime(env, config));
    if (!base) c.log.warn("PUBLIC_BASE_URL is not set: auto-publishing is off until a request arrives");
    await c.tuning.load();
    return c;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

type QueueJob =
  | { sourceId: string }
  | { insightPubId: string }
  | { publishId: string };

async function enqueueJobs(env: Env, jobs: QueueJob[]) {
  for (let i = 0; i < jobs.length; i += 100) {
    await env.FETCH_QUEUE.sendBatch(jobs.slice(i, i + 100).map((body) => ({ body })));
  }
  return { queued: jobs.length };
}

async function enqueueFetch(env: Env, ids: string[]) {
  return enqueueJobs(env, ids.map((id) => ({ sourceId: id })));
}

// Timing: one JSON line per request, cron run and queue message, to Workers Logs only (console). Never to D1: that would be a
// write per request. Workers Logs keeps each invocation's CPU time next to these lines, so CPU can be grouped by route.
// ms is wall time (Workers' clock moves only while waiting for I/O); cold = the first call this Worker copy serves, which
// also builds the container.
const trace = new AppLogger([new ConsoleSink(true)]);
let warm = false;
async function timed<T>(kind: string, info: LogData, run: () => Promise<T>, shouldLog: (res: T) => boolean = () => true): Promise<T> {
  const cold = !warm;
  warm = true;
  const t0 = Date.now();
  let failed = false;
  let logged = false;
  try {
    const res = await run();
    if (shouldLog(res)) {
      logged = true;
      trace.info("timing", { kind, ...info, ms: Date.now() - t0, cold });
    }
    return res;
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    if (failed && !logged) trace.info("timing", { kind, ...info, ms: Date.now() - t0, cold, failed: true });
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/media/") && !url.pathname.startsWith("/pub/")) return env.ASSETS.fetch(req);
    const info: LogData = { method: req.method, route: url.pathname, bytesIn: Number(req.headers.get("content-length")) || 0 };
    return timed("request", info, async () => {
      const res = await handle(req, url, env, ctx, (route) => (info.route = route));
      info.status = res.status;
      return res;
    }, (res) => !(info.route === "/api/health" && res.status === 200));
  },

  async scheduled(event: { cron: string }, env: Env) {
    await timed("cron", { cron: event.cron }, () => runCron(event, env), (active) => active);
  },

  async queue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: Env) {
    await timed("queue", { messages: batch.messages.length }, () => runQueue(batch, env));
  },
};

async function handle(req: Request, url: URL, env: Env, ctx: Ctx, onRoute: (route: string) => void): Promise<Response> {
  // Public, no login: only finished Flow results, so Meta can download them when publishing.
  if (url.pathname.startsWith("/pub/results/")) {
    onRoute("/pub/results/:file");
    return servePublicMedia(req, url.pathname, cloudflareMedia(env, null).media);
  }
  if (url.pathname.startsWith("/pub/")) return new Response("Not found", { status: 404 }); // nothing else is public
  const c = await container(env, url.origin);
  const res = await makeApp(c, { onFetch: (ids) => enqueueFetch(env, ids), onRoute }).fetch(req);
  ctx.waitUntil(c.log.flush()); // log lines still being written to D1
  return res;
}

async function runCron(event: { cron: string }, env: Env): Promise<boolean> {
  const c = await container(env);
  try {
    if (event.cron === "* * * * *") {
      const dueIds = await c.publishingService.dueIds(c.log);
      await enqueueJobs(env, dueIds.map((id) => ({ publishId: id })));
      return dueIds.length > 0;
    }
    await Promise.all([c.tuning.refresh(), c.meta.sync(true)]);
    const [sourceIds, insightIds] = await Promise.all([
      c.trendFetchService.fetchPlan("due", c.meta.usage >= 75),
      c.insightsService.dueIds(),
    ]);
    await enqueueJobs(env, [
      ...sourceIds.map((id) => ({ sourceId: id })),
      ...insightIds.map((id) => ({ insightPubId: id })),
    ]);
    await c.housekeeping();
    c.log.info(`Hourly: ${sourceIds.length} source(s) queued, ${insightIds.length} insight(s) queued, Meta usage ${c.meta.usage}%`);
    return true;
  } catch (e) {
    c.log.error(`Cron ${event.cron}: ${(e as Error).message}`);
    return true;
  } finally {
    await c.log.flush();
  }
}

async function runQueue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: Env) {
  const c = await container(env);
  await c.tuning.refresh();
  for (const m of batch.messages) {
    const job = m.body;
    if ("sourceId" in job) {
      const r = await c.trendFetchService.fetchSource(job.sourceId);
      if (r.error) c.log.warn(`${job.sourceId}: ${r.error}`, { source: job.sourceId });
      else if (r.newPosts > 0) c.log.info(`${job.sourceId}: ${r.posts} posts, ${r.newPosts} new`, { source: job.sourceId });
    } else if ("insightPubId" in job) {
      await c.insightsService.collectOne(job.insightPubId, c.log);
    } else if ("publishId" in job) {
      await c.publishingService.publishOne(job.publishId, c.log);
    }
    m.ack();
  }
  await c.log.flush();
}
