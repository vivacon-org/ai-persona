import type { ExecutionContext } from "@cloudflare/workers-types";
import { makeApp } from "@/app/app";
import type { Container } from "@/app/build";
import { buildPlatform, type Platform } from "@/app/platform";
import { LEGACY_PERSONA_ID } from "@/modules/accounts";
import { configFrom } from "@/modules/shared/infra/config/config";
import { CloudflareD1Provider } from "@/modules/shared/infra/persistence/cloudflare-d1-provider";
import { PublicationScheduleImpl, stalePublishingCutoff } from "@/modules/publishing";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { LogData } from "@/modules/shared/domain/valueobject/log-level";
import { AppLogger } from "@/modules/shared/infra/logging/app-logger";
import { ConsoleSink } from "@/modules/shared/infra/logging/console-sink";
import { servePublicMedia } from "@/modules/shared/infra/http/public-media";
import type { CloudflareEnv, QueueJob, QueueWork } from "./bindings/cloudflare-env";
import { refuseFlood } from "@/app/request-limit";
import { cloudflareMedia, cloudflareRequestLimiter, cloudflareRuntime } from "./runtime";
import { WORKER_PATHS } from "./worker-paths";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

// Cloudflare Worker entry point: same API and web client as local; only the runtime (worker/runtime.ts) differs.
// Cloudflare invokes the 3 handlers exported below:
//   - fetch:     HTTP requests to /api/*, /media/*, /pub/*, /p/* (static assets are served directly from env.ASSETS)
//   - scheduled: Cron "0 * * * *" (one planning job per persona, platform housekeeping) and "* * * * *" (publish scheduled posts)
//   - queue:     One job per message, each for one persona (trend fetch, insight collection, scheduled publish, Autopilot step,
//                hourly planning)
// Target the Free plan budget (10 ms CPU / 50 subrequests per call): each source is its own queue message
// so trend fetches never add up, and the every-minute cron fast-paths via a single D1 lookup before DI setup.

// ============================================================================
// External entry points (called by Cloudflare runtime)
// ============================================================================

// The method names `fetch`, `scheduled`, and `queue` are fixed by Cloudflare's ES Modules Worker contract.
// `env` and `context` are created and passed by Cloudflare's runtime from `wrangler.jsonc` + deployed secrets.
export default {
  async fetch(request: Request, env: CloudflareEnv, context: ExecutionContext): Promise<Response> {
    const url: URL = new URL(request.url);
    if (!WORKER_PATHS.some((prefix) => url.pathname.startsWith(prefix)))
      // Cloudflare built-in Static Assets fetcher (`assets.binding: "ASSETS"` in wrangler.jsonc)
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
        const response: Response = await handleRequest(request, url, env, context, (route) => (info.route = route));
        info.status = response.status;
        return response;
      },
      (response) => !(info.route === "/api/health" && response.status === 200),
    );
  },

  async scheduled(event: { cron: string }, env: CloudflareEnv) {
    await timed(
      "cron",
      { cron: event.cron },
      () => handleCron(event, env),
      (active) => active,
    );
  },

  async queue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: CloudflareEnv) {
    await timed("queue", { messages: batch.messages.length }, () => handleQueue(batch, env));
  },
};

// ============================================================================
// Entry point handlers (internal, called by export default above)
// ============================================================================

async function handleRequest(
  request: Request,
  url: URL,
  env: CloudflareEnv,
  context: ExecutionContext,
  onRoute: (route: string) => void,
): Promise<Response> {
  // Public, no login: only finished Flow results, so Meta can download them when publishing.
  if (url.pathname.startsWith("/pub/results/")) {
    onRoute("/pub/results/:file");
    // Not through makeApp, so its flood limit is applied here.
    const ip: string | null = request.headers.get("cf-connecting-ip");
    const refused: Response | null = await refuseFlood(cloudflareRequestLimiter(env), ip, url.pathname);
    if (refused) return refused;
    return servePublicMedia(request, url.pathname, publicMediaStore(env));
  }
  if (url.pathname.startsWith("/pub/")) return new Response("Not found", { status: 404 }); // nothing else is public
  const { appPlatform, app }: CachedApp = await honoApp(env, url.origin);
  routeCallbacks.set(request, onRoute);
  let response: Response;
  try {
    response = await app.fetch(request);
  } finally {
    routeCallbacks.delete(request);
  }
  // Cloudflare built-in ExecutionContext.waitUntil: finish flushing D1 logs after returning the response
  context.waitUntil(appPlatform.flush());
  return response;
}

async function handleCron(event: { cron: string }, env: CloudflareEnv): Promise<boolean> {
  if (event.cron === "* * * * *") {
    // One index lookup before any setup: most minutes nothing is due.
    const personaIds: string[] = await personasWithDuePublications(env);
    if (!personaIds.length) return false;
    const appPlatform: Platform = await platform(env);
    let queued: number = 0;
    try {
      for (const personaId of personaIds) {
        try {
          const persona: Container = await appPlatform.personaContainer(personaId);
          const dueIds: string[] = await persona.publishingService.dueIds(persona.log);
          await enqueueJobs(
            env,
            dueIds.map((id) => ({ personaId, publishId: id })),
          );
          queued += dueIds.length;
        } catch (error) {
          appPlatform.log.error(`Cron ${event.cron}: ${errorMessage(error)}`, { persona: personaId });
        }
      }
      return queued > 0;
    } finally {
      await appPlatform.flush();
    }
  }
  const appPlatform: Platform = await platform(env);
  try {
    const personaIds: string[] = await appPlatform.personaIds();
    // Each persona plans its own hour in its own queue message (its own CPU and subrequest budget).
    await enqueueJobs(
      env,
      personaIds.map((personaId) => ({ personaId, hourly: true })),
    );
    await appPlatform.housekeeping();
    appPlatform.log.info(`Hourly: ${personaIds.length} persona(s) queued for planning`);
    return true;
  } catch (error) {
    appPlatform.log.error(`Cron ${event.cron}: ${errorMessage(error)}`);
    return true;
  } finally {
    await appPlatform.flush();
  }
}

/** One persona's hourly work: queue its due sources, insights and analytics, then prune its old data. */
async function planHour(persona: Container, env: CloudflareEnv): Promise<void> {
  await persona.integrations.sync(true);
  const [sourceIds, insightIds] = await Promise.all([
    persona.trendFetchService.fetchPlan("due", persona.log),
    persona.insightsService.dueIds(),
  ]);
  const runIds: string[] = await persona.autopilotPlanService.plan();
  const work: QueueWork[] = [
    ...sourceIds.map((id) => ({ sourceId: id })),
    ...insightIds.map((id) => ({ insightPubId: id })),
    ...(await persona.analyticsService.readyPlatforms()).map((analyticsPlatform) => ({ analyticsPlatform })),
    { inboxSync: true },
    ...runIds.map((autopilotRunId) => ({ autopilotRunId })),
  ];
  await enqueueJobs(
    env,
    work.map((job) => ({ ...job, personaId: persona.personaId })),
  );
  await persona.refreshConnections().catch((error: Error) => persona.log.warn(`Connections: ${error.message}`));
  await persona.housekeeping();
  const usage: string = (await persona.integrations.services())
    .filter((service) => service.connected && service.usage?.percent != null)
    .map((service) => `, ${service.name} usage ${service.usage?.percent}%`)
    .join("");
  persona.log.info(`Hourly: ${sourceIds.length} source(s) queued, ${insightIds.length} insight(s) queued${usage}`);
}

async function handleQueue(batch: { messages: { body: QueueJob; ack(): void }[] }, env: CloudflareEnv) {
  const appPlatform: Platform = await platform(env);
  const refreshed: Set<Container> = new Set();
  for (const message of batch.messages) {
    const job: QueueJob = message.body;
    const personaId: string = job.personaId ?? job.tenantId ?? LEGACY_PERSONA_ID;
    try {
      const persona: Container = await appPlatform.personaContainer(personaId);
      if (!refreshed.has(persona)) {
        refreshed.add(persona);
        await persona.tuningService.refresh();
      }
      await runJob(persona, job, env);
    } catch (error) {
      appPlatform.log.error(`Queue job: ${errorMessage(error)}`, { persona: personaId });
    }
    // Cloudflare built-in Queue message.ack: marks this job done so Cloudflare won't retry it
    message.ack();
  }
  await appPlatform.flush();
}

async function runJob(persona: Container, job: QueueJob, env: CloudflareEnv): Promise<void> {
  if ("sourceId" in job) {
    const fetchResult: { posts: number; newPosts: number; error: string | null } =
      await persona.trendFetchService.fetchSource(job.sourceId);
    if (fetchResult.error) persona.log.warn(`${job.sourceId}: ${fetchResult.error}`, { source: job.sourceId });
    else if (fetchResult.newPosts > 0)
      persona.log.info(`${job.sourceId}: ${fetchResult.posts} posts, ${fetchResult.newPosts} new`, {
        source: job.sourceId,
      });
  } else if ("insightPubId" in job) {
    await persona.insightsService.collectOne(job.insightPubId, persona.log);
  } else if ("publishId" in job) {
    await persona.publishingService.publishOne(job.publishId, persona.log);
  } else if ("inboxSync" in job) {
    await persona.inboxService.sync(persona.log);
  } else if ("autopilotRunId" in job) {
    // One step per message (one picture or clip): each has its own time and CPU budget.
    if ((await persona.autopilotMakerService.advance(job.autopilotRunId, persona.log)) === "again")
      await enqueueAutopilot(env, persona.personaId, [job.autopilotRunId]);
  } else if ("hourly" in job) {
    await planHour(persona, env);
  } else if ((await persona.analyticsService.readyPlatforms()).includes(job.analyticsPlatform)) {
    await persona.analyticsService.sync(job.analyticsPlatform);
  }
}

// ============================================================================
// Supportive functions (DI container, app cache, queue, cron check, timing)
// ============================================================================

type HonoApp = ReturnType<typeof makeApp>;
type CachedApp = { appPlatform: Platform; app: HonoApp };

let ready: Promise<Platform> | null = null;
let cachedApp: Promise<CachedApp> | null = null;
let cachedPublicMedia: MediaStore | null = null;
const routeCallbacks: WeakMap<Request, (route: string) => void> = new WeakMap();

function publicMediaStore(env: CloudflareEnv): MediaStore {
  cachedPublicMedia ??= cloudflareMedia(env, null).media;
  return cachedPublicMedia;
}

function platform(env: CloudflareEnv, origin?: string): Promise<Platform> {
  ready ??= (async () => {
    const vars: Record<string, string> = Object.fromEntries(
      Object.entries(env).filter(([, value]) => typeof value === "string"),
    ) as Record<string, string>;
    // Set PUBLIC_BASE_URL: a cron can start the Worker before any request, and then there is no origin to use.
    const base: string = vars.PUBLIC_BASE_URL || origin || "";

    const config: Config = configFrom({
      ...vars,
      PUBLIC_MEDIA_BASE_URL: base ? base.replace(/\/$/, "") + "/pub" : "",
    });
    // Secrets are injected at runtime (npm run cf:secrets): APP_SECRET, and the owner's first API keys.
    const appPlatform: Platform = buildPlatform(config, cloudflareRuntime(env, config));
    if (!base) appPlatform.log.warn("PUBLIC_BASE_URL is not set: auto-publishing is off until a request arrives");
    return appPlatform;
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

function honoApp(env: CloudflareEnv, origin: string): Promise<CachedApp> {
  cachedApp ??= platform(env, origin)
    .then((appPlatform) => ({
      appPlatform,
      app: makeApp(appPlatform, {
        onFetch: (persona, ids) => enqueueFetch(env, persona.personaId, ids),
        onAutopilot: (persona, runIds) => enqueueAutopilot(env, persona.personaId, runIds),
        onRoute: (route, request) => {
          if (request) routeCallbacks.get(request)?.(route);
        },
      }),
    }))
    .catch((error) => {
      cachedApp = null;
      throw error;
    });
  return cachedApp;
}

async function enqueueJobs(env: CloudflareEnv, jobs: QueueJob[]) {
  for (let i: number = 0; i < jobs.length; i += 100) {
    // Cloudflare built-in Queue producer (`queues.producers[].binding: "FETCH_QUEUE"` in wrangler.jsonc)
    await env.FETCH_QUEUE.sendBatch(jobs.slice(i, i + 100).map((body) => ({ body })));
  }
  return { queued: jobs.length };
}

async function enqueueFetch(env: CloudflareEnv, personaId: string, ids: string[]) {
  return enqueueJobs(
    env,
    ids.map((id) => ({ personaId, sourceId: id })),
  );
}

async function enqueueAutopilot(env: CloudflareEnv, personaId: string, runIds: string[]): Promise<void> {
  await enqueueJobs(
    env,
    runIds.map((autopilotRunId) => ({ personaId, autopilotRunId })),
  );
}

/**
 * The personas with a scheduled post due (or stuck), straight from D1 before any setup: the every-minute cron
 * mostly finds none. Same query and stale cutoff as PublishingService.dueIds.
 */
async function personasWithDuePublications(env: CloudflareEnv): Promise<string[]> {
  const now: number = Date.now();
  return new PublicationScheduleImpl(new CloudflareD1Provider(env.DB)).personasDueOrStale(
    now,
    stalePublishingCutoff(now),
  );
}

// Timing: one JSON line per request, cron run and queue message, to Workers Logs only (console). Never to D1: that would be a
// write per request. Workers Logs keeps each invocation's CPU time next to these lines, so CPU can be grouped by route.
// ms is wall time (Workers' clock moves only while waiting for I/O); cold = the first call this Worker copy serves, which
// also builds the container.
const trace: Log = new AppLogger([new ConsoleSink(true)]);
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
