import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { compress } from "hono/compress";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { join } from "node:path";
import { makeApp } from "../app/app";
import { makeContainer } from "../app/container";
import type { Log } from "../modules/shared/domain/port/logger";
import { parseEnv } from "../modules/shared/infra/config/config";
import { contentType } from "../modules/shared/infra/storage/cloud-media-store";
import { LocalMediaStore } from "../modules/shared/infra/storage/local-media-store";
import type { FetchProgress, FetchSummary } from "../modules/trends";
import { loadTlsConfig, type TlsOptions } from "./tls";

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
// Public finished media endpoint for auto-publishing (Instagram / Facebook download from /pub/results/<file>).
// Registered before the SPA catch-all so Meta receives the raw image/video instead of index.html.
const publicMedia: LocalMediaStore = new LocalMediaStore(
  join(container.config.dataDir, "media"),
  container.config.publicMediaBaseUrl,
);
app.on(["GET", "HEAD"], "/pub/results/*", async (context) => {
  const pathname: string = new URL(context.req.url).pathname;
  let key: string;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    key = decodeURIComponent(pathname.slice("/pub/".length));
    bytes = new Uint8Array(await publicMedia.read(key));
  } catch {
    return context.body(null, 404);
  }
  const headers: Headers = new Headers({
    "Content-Type": contentType(key),
    "Cache-Control": "public, max-age=86400",
    "Accept-Ranges": "bytes",
    "Content-Length": String(bytes.length),
  });
  if (context.req.method === "HEAD") return new Response(null, { headers });
  const rangeHeader: string | null = context.req.header("Range") ?? null;
  if (!rangeHeader) return new Response(bytes, { headers });
  const match: RegExpExecArray | null = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
  if (!match || (!match[1] && !match[2])) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
  }
  const start: number = match[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match[2]));
  const end: number = match[1] && match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
  if (start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(bytes.subarray(start, end + 1), { status: 206, headers });
});

const distCandidates: string[] = [
  join(import.meta.dirname, "client/dist"),
  join(import.meta.dirname, "../../../client/dist"),
];
const dist: string | undefined = distCandidates.find((candidate) => existsSync(candidate));
if (dist) {
  app.use("/assets/*", async (context, next) => {
    await next();
    if (context.res.ok) context.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("/assets/*", compress());
  app.use("/*", serveStatic({ root: dist }));
  app.get("*", serveStatic({ path: join(dist, "index.html") }));
}

function readNodeEnv(root: string): Record<string, string | undefined> {
  let fileEnv: Record<string, string> = {};
  try {
    fileEnv = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  } catch {
    // No .env file (expected when secrets are injected via runtime environment variables).
  }
  const merged: Record<string, string | undefined> = { ...fileEnv };
  for (const [key, value] of Object.entries(process.env)) {
    if (value) merged[key] = value;
  }
  return merged;
}

const nodeEnv: Record<string, string | undefined> = readNodeEnv(container.config.root);
const initEmail: string | undefined = nodeEnv.INIT_ACCOUNT_EMAIL?.trim();
const initPassword: string | undefined = nodeEnv.INIT_ACCOUNT_PASSWORD?.trim();
if (initEmail && initPassword && !(await container.authService.email())) {
  try {
    await container.authService.setAccount(initEmail, initPassword);
    log.info(`Initialized master account for ${initEmail.toLowerCase()}`);
  } catch (error) {
    log.error(`Failed to initialize master account: ${(error as Error).message}`);
  }
}

const host: string = nodeEnv.WEB_HOST?.trim() || "127.0.0.1";
const tls: TlsOptions | null = await loadTlsConfig(container.config.root, container.config.dataDir, log);
if (tls) {
  serve(
    {
      fetch: app.fetch,
      port: container.config.port,
      hostname: host,
      createServer: createHttpsServer,
      serverOptions: { key: tls.key, cert: tls.cert },
    },
    () => log.info(`AI Persona web: https://${tls.domain ?? host}:${container.config.port}`),
  );
} else {
  serve({ fetch: app.fetch, port: container.config.port, hostname: host }, () =>
    log.info(`AI Persona web: http://${host === "0.0.0.0" ? "localhost" : host}:${container.config.port}`),
  );
}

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
