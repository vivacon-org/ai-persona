import { makeApp } from "../app/app";
import { buildContainer, type Container } from "../app/build";
import { configFrom } from "../modules/shared/infra/config/config";
import type { LogData } from "../modules/shared/domain/valueobject/log-level";
import { AppLogger } from "../modules/shared/infra/logging/app-logger";
import { ConsoleSink } from "../modules/shared/infra/logging/console-sink";
import type { Ctx } from "./ctx";
import type { Env } from "./env";
import type { QueueJob } from "./queue-job";
import { cloudflareMedia, cloudflareRuntime } from "./runtime";
import { servePublicMedia } from "./public-media";

// Cloudflare Worker: same API and web client as the Mac; only the runtime (worker/runtime.ts) differs.
// Cron "0 * * * *": one queue message per due source, insights, housekeeping. Cron "* * * * *": publish scheduled posts.
// Free plan: 10 ms CPU per call, 50 outside requests per call. Each source is its own queue message, so a fetch never adds up.

let ready: Promise<Container> | null = null;
function container(env: Env, origin?: string): Promise<Container> {
  ready ??= (async () => {
    const vars: Record<string, string> = Object.fromEntries(
      Object.entries(env).filter(([, value]) => typeof value === "string"),
    ) as Record<string, string>;
    // Set PUBLIC_BASE_URL: a cron can start the Worker before any request, and then there is no origin to use.
    const base: string = vars.PUBLIC_BASE_URL || origin || "";
    const config: import("../modules/shared/domain/valueobject/config").Config = configFrom({
      ...vars,
      PUBLIC_MEDIA_BASE_URL: base ? base.replace(/\/$/, "") + "/pub" : "",
    });
    // Secrets are injected at runtime (npm run cf:secrets): APP_SECRET, META_ACCESS_TOKEN, GEMINI_API_KEY.
    const appContainer: ReturnType<typeof buildContainer> = buildContainer(
      config,
      await cloudflareRuntime(env, config),
    );
    if (!base) appContainer.log.warn("PUBLIC_BASE_URL is not set: auto-publishing is off until a request arrives");
    await appContainer.tuning.load();
    return appContainer;
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

async function enqueueJobs(env: Env, jobs: QueueJob[]) {
  for (let i: number = 0; i < jobs.length; i += 100) {
    await env.FETCH_QUEUE.sendBatch(jobs.slice(i, i + 100).map((body) => ({ body })));
  }
  return { queued: jobs.length };
}

async function enqueueFetch(env: Env, ids: string[]) {
  return enqueueJobs(
    env,
    ids.map((id) => ({ sourceId: id })),
  );
}

// Timing: one JSON line per request, cron run and queue message, to Workers Logs only (console). Never to D1: that would be a
// write per request. Workers Logs keeps each invocation's CPU time next to these lines, so CPU can be grouped by route.
// ms is wall time (Workers' clock moves only while waiting for I/O); cold = the first call this Worker copy serves, which
// also builds the container.
const trace: AppLogger = new AppLogger([new ConsoleSink(true)]);
let warm: boolean = false;
async function timed<T>(
  kind: string,
  info: LogData,
  run: () => Promise<T>,
  shouldLog: (result: T) => boolean = () => true,
): Promise<T> {
  const cold: boolean = !warm;
  warm = true;
  const startedAt: number = Date.now();
  let failed: boolean = false;
  let logged: boolean = false;
  try {
    const result: Awaited<T> = await run();
    if (shouldLog(result)) {
      logged = true;
      trace.info("timing", { kind, ...info, ms: Date.now() - startedAt, cold });
    }
    return result;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (failed && !logged) trace.info("timing", { kind, ...info, ms: Date.now() - startedAt, cold, failed: true });
  }
}

export default {
  async fetch(request: Request, env: Env, context: Ctx): Promise<Response> {
    const url: import("node:url").URL = new URL(request.url);
    if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/media/") && !url.pathname.startsWith("/pub/"))
      return env.ASSETS.fetch(request);
    const info: LogData = {
      method: request.method,
      route: url.pathname,
      bytesIn: Number(request.headers.get("content-length")) || 0,
    };
    return timed(
      "request",
      info,
      async () => {
        const response: Response = await handle(request, url, env, context, (route) => (info.route = route));
        info.status = response.status;
        return response;
      },
      (response) => !(info.route === "/api/health" && response.status === 200),
    );
  },

  async scheduled(event: { cron: string }, env: Env) {
    await timed(
      "cron",
      { cron: event.cron },
      () => runCron(event, env),
      (active) => active,
    );
  },

  async queue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: Env) {
    await timed("queue", { messages: batch.messages.length }, () => runQueue(batch, env));
  },
};

async function handle(
  request: Request,
  url: URL,
  env: Env,
  context: Ctx,
  onRoute: (route: string) => void,
): Promise<Response> {
  // Public, no login: only finished Flow results, so Meta can download them when publishing.
  if (url.pathname.startsWith("/pub/results/")) {
    onRoute("/pub/results/:file");
    return servePublicMedia(request, url.pathname, cloudflareMedia(env, null).media);
  }
  if (url.pathname.startsWith("/pub/")) return new Response("Not found", { status: 404 }); // nothing else is public
  const appContainer: {
    runtime: "mac" | "cloudflare";
    log: AppLogger;
    logRepo: import("../modules/settings/index").SqliteLogRepo;
    cleanupService: import("../modules/studio/index").CleanupService;
    config: import("../modules/shared/domain/valueobject/config").Config;
    db: import("../modules/shared/infra/persistence/sqlite").Sql;
    files: import("../modules/shared/domain/port/media-store").MediaStore;
    meta: import("../modules/shared/infra/client/meta-graph").MetaGraph;
    gemini: import("../modules/shared/infra/client/gemini-client").GeminiClient;
    limiter: import("../modules/shared/infra/client/rate-limiter").RateLimiter;
    hashtags: import("../modules/trends/index").SqliteHashtagCache;
    sourceStatsRepo: import("../modules/trends/index").SqliteSourceStatsRepo;
    auth: import("../modules/settings/index").Auth;
    tuning: import("../modules/settings/index").TuningStore;
    persona: import("../modules/settings/index").StoredPersona;
    models: import("../modules/shared/infra/client/model-catalog").ModelCatalog;
    sourcesService: import("../modules/trends/index").SourcesService;
    trendFetchService: import("../modules/trends/index").TrendFetcher;
    trendsService: import("../modules/trends/index").TrendsService;
    candidatesService: import("../modules/studio/index").CandidatesService;
    postsService: import("../modules/publishing/index").PostsService;
    publishingService: import("../modules/publishing/index").PublishingService;
    insightsService: import("../modules/publishing/index").InsightsService;
    watermark: import("../app/watermark-feature").WatermarkFeature | null;
    housekeeping: () => Promise<void>;
  } = await container(env, url.origin);
  const response: Response = await makeApp(appContainer, { onFetch: (ids) => enqueueFetch(env, ids), onRoute }).fetch(
    request,
  );
  context.waitUntil(appContainer.log.flush()); // log lines still being written to D1
  return response;
}

async function runCron(event: { cron: string }, env: Env): Promise<boolean> {
  const appContainer: {
    runtime: "mac" | "cloudflare";
    log: AppLogger;
    logRepo: import("../modules/settings/index").SqliteLogRepo;
    cleanupService: import("../modules/studio/index").CleanupService;
    config: import("../modules/shared/domain/valueobject/config").Config;
    db: import("../modules/shared/infra/persistence/sqlite").Sql;
    files: import("../modules/shared/domain/port/media-store").MediaStore;
    meta: import("../modules/shared/infra/client/meta-graph").MetaGraph;
    gemini: import("../modules/shared/infra/client/gemini-client").GeminiClient;
    limiter: import("../modules/shared/infra/client/rate-limiter").RateLimiter;
    hashtags: import("../modules/trends/index").SqliteHashtagCache;
    sourceStatsRepo: import("../modules/trends/index").SqliteSourceStatsRepo;
    auth: import("../modules/settings/index").Auth;
    tuning: import("../modules/settings/index").TuningStore;
    persona: import("../modules/settings/index").StoredPersona;
    models: import("../modules/shared/infra/client/model-catalog").ModelCatalog;
    sourcesService: import("../modules/trends/index").SourcesService;
    trendFetchService: import("../modules/trends/index").TrendFetcher;
    trendsService: import("../modules/trends/index").TrendsService;
    candidatesService: import("../modules/studio/index").CandidatesService;
    postsService: import("../modules/publishing/index").PostsService;
    publishingService: import("../modules/publishing/index").PublishingService;
    insightsService: import("../modules/publishing/index").InsightsService;
    watermark: import("../app/watermark-feature").WatermarkFeature | null;
    housekeeping: () => Promise<void>;
  } = await container(env);
  try {
    if (event.cron === "* * * * *") {
      const dueIds: string[] = await appContainer.publishingService.dueIds(appContainer.log);
      await enqueueJobs(
        env,
        dueIds.map((id) => ({ publishId: id })),
      );
      return dueIds.length > 0;
    }
    await Promise.all([appContainer.tuning.refresh(), appContainer.meta.sync(true)]);
    const [sourceIds, insightIds]: [string[], string[]] = await Promise.all([
      appContainer.trendFetchService.fetchPlan("due", appContainer.meta.usage >= 75),
      appContainer.insightsService.dueIds(),
    ]);
    await enqueueJobs(env, [
      ...sourceIds.map((id) => ({ sourceId: id })),
      ...insightIds.map((id) => ({ insightPubId: id })),
    ]);
    await appContainer.housekeeping();
    appContainer.log.info(
      `Hourly: ${sourceIds.length} source(s) queued, ${insightIds.length} insight(s) queued, Meta usage ${appContainer.meta.usage}%`,
    );
    return true;
  } catch (error) {
    appContainer.log.error(`Cron ${event.cron}: ${(error as Error).message}`);
    return true;
  } finally {
    await appContainer.log.flush();
  }
}

async function runQueue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: Env) {
  const appContainer: {
    runtime: "mac" | "cloudflare";
    log: AppLogger;
    logRepo: import("../modules/settings/index").SqliteLogRepo;
    cleanupService: import("../modules/studio/index").CleanupService;
    config: import("../modules/shared/domain/valueobject/config").Config;
    db: import("../modules/shared/infra/persistence/sqlite").Sql;
    files: import("../modules/shared/domain/port/media-store").MediaStore;
    meta: import("../modules/shared/infra/client/meta-graph").MetaGraph;
    gemini: import("../modules/shared/infra/client/gemini-client").GeminiClient;
    limiter: import("../modules/shared/infra/client/rate-limiter").RateLimiter;
    hashtags: import("../modules/trends/index").SqliteHashtagCache;
    sourceStatsRepo: import("../modules/trends/index").SqliteSourceStatsRepo;
    auth: import("../modules/settings/index").Auth;
    tuning: import("../modules/settings/index").TuningStore;
    persona: import("../modules/settings/index").StoredPersona;
    models: import("../modules/shared/infra/client/model-catalog").ModelCatalog;
    sourcesService: import("../modules/trends/index").SourcesService;
    trendFetchService: import("../modules/trends/index").TrendFetcher;
    trendsService: import("../modules/trends/index").TrendsService;
    candidatesService: import("../modules/studio/index").CandidatesService;
    postsService: import("../modules/publishing/index").PostsService;
    publishingService: import("../modules/publishing/index").PublishingService;
    insightsService: import("../modules/publishing/index").InsightsService;
    watermark: import("../app/watermark-feature").WatermarkFeature | null;
    housekeeping: () => Promise<void>;
  } = await container(env);
  await appContainer.tuning.refresh();
  for (const message of batch.messages) {
    const job: QueueJob = message.body;
    if ("sourceId" in job) {
      const fetchResult: { posts: number; newPosts: number; error: string | null } =
        await appContainer.trendFetchService.fetchSource(job.sourceId);
      if (fetchResult.error) appContainer.log.warn(`${job.sourceId}: ${fetchResult.error}`, { source: job.sourceId });
      else if (fetchResult.newPosts > 0)
        appContainer.log.info(`${job.sourceId}: ${fetchResult.posts} posts, ${fetchResult.newPosts} new`, {
          source: job.sourceId,
        });
    } else if ("insightPubId" in job) {
      await appContainer.insightsService.collectOne(job.insightPubId, appContainer.log);
    } else if ("publishId" in job) {
      await appContainer.publishingService.publishOne(job.publishId, appContainer.log);
    }
    message.ack();
  }
  await appContainer.log.flush();
}
