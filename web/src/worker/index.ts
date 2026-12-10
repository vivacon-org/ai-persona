import { makeApp } from "../server/app";
import { buildContainer, type Container } from "../server/build";
import { configFrom } from "../infra/config";
import { contentType, type D1Database } from "../infra/cloudflare";
import { cloudflareMedia, cloudflareRuntime, type MediaBindings } from "./runtime";

// Cloudflare Worker: same API and web client as the Mac; only the runtime (worker/runtime.ts) differs.
// Cron "0 * * * *": one queue message per due source, insights, housekeeping. Cron "* * * * *": publish scheduled posts.
// Free plan: 10 ms CPU per call, 50 outside requests per call. Each source is its own queue message, so a fetch never adds up.

interface Env extends MediaBindings {
  DB: D1Database;
  FETCH_QUEUE: { sendBatch(messages: { body: unknown }[]): Promise<void> };
  ASSETS: { fetch(req: Request): Promise<Response> };
  [key: string]: unknown;
}
interface Ctx {
  waitUntil(p: Promise<unknown>): void;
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

async function enqueueFetch(env: Env, ids: string[]) {
  if (ids.length) await env.FETCH_QUEUE.sendBatch(ids.map((id) => ({ body: { sourceId: id } })));
  return { queued: ids.length };
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    // Public, no login: only finished Flow images, so Meta can download them when publishing.
    if (url.pathname.startsWith("/pub/results/")) {
      const key = decodeURIComponent(url.pathname.slice("/pub/".length));
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = new Uint8Array(await cloudflareMedia(env, null).media.read(key));
      } catch {
        return new Response("Not found", { status: 404 });
      }
      return new Response(bytes, { headers: { "Content-Type": contentType(key), "Cache-Control": "public, max-age=86400" } });
    }
    if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/media/")) return env.ASSETS.fetch(req);
    const c = await container(env, url.origin);
    const res = await makeApp(c, { onFetch: (ids) => enqueueFetch(env, ids) }).fetch(req);
    ctx.waitUntil(c.log.flush()); // log lines still being written to D1
    return res;
  },

  async scheduled(event: { cron: string }, env: Env) {
    const c = await container(env);
    try {
      if (event.cron === "* * * * *") await c.publishing.publishDue(c.log);
      else {
        await Promise.all([c.tuning.refresh(), c.meta.sync(true)]);
        const ids = await c.trendFetch.fetchPlan("due", c.meta.usage >= 75);
        await enqueueFetch(env, ids);
        const insights = await c.insights.collectMetrics(c.log);
        await c.housekeeping();
        c.log.info(`Hourly: ${ids.length} source(s) queued, ${insights} insight reading(s), Meta usage ${c.meta.usage}%`);
      }
    } catch (e) {
      c.log.error(`Cron ${event.cron}: ${(e as Error).message}`);
    } finally {
      await c.log.flush();
    }
  },

  async queue(batch: { messages: { body: { sourceId: string }; ack(): void }[] }, env: Env) {
    const c = await container(env);
    await c.tuning.refresh();
    for (const m of batch.messages) {
      const r = await c.trendFetch.fetchSource(m.body.sourceId);
      if (r.error) c.log.warn(`${m.body.sourceId}: ${r.error}`, { source: m.body.sourceId });
      else c.log.info(`${m.body.sourceId}: ${r.posts} posts, ${r.newPosts} new`, { source: m.body.sourceId });
      m.ack();
    }
    await c.log.flush();
  },
};
