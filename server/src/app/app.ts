import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { matchedRoutes, routePath } from "hono/route";
import { accountRoutes, clientNetwork, SESSION_COOKIE, sessionOf, type SessionInfo } from "@/modules/accounts";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { MAX_UPLOAD_BYTES } from "@/modules/shared/domain/valueobject/media-item";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { parseBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalNonNegInt } from "@/modules/shared/infra/http/request-validators";
import type { FetchProgress, FetchSummary } from "@/modules/trends";
import type { Container } from "./build";
import { csrfProtection } from "./csrf-protection";
import type { Platform } from "./platform";
import { refuseBusyUser, refuseFlood } from "./request-limit";
import { securityHeaders } from "./security-headers";
import { webhookRoutes } from "./webhook-routes";
import { computeCounts } from "./pipeline-counts";
import { postRoutes } from "@/modules/publishing/routes";
import { analyticsRoutes } from "@/modules/publishing/analytics-routes";
import { settingsRoutes } from "@/modules/settings/routes";
import { socialRoutes } from "@/modules/settings/social-routes";
import { featureRoutes } from "./feature-routes";
import { integrationRoutes } from "./integration-routes";
import { autopilotRoutes } from "@/modules/autopilot";
import { BROWSER_WORKER_PATH, browserRoutes, browserWorkerRoutes } from "@/modules/browser";
import { inboxRoutes } from "@/modules/inbox";
import { offerRoutes, publicLinkRoutes } from "@/modules/offers";
import { characterRoutes } from "@/modules/character/routes";
import { storageRoutes } from "@/modules/storage";
import { studioRoutes } from "@/modules/studio/routes";
import { trendRoutes } from "@/modules/trends/routes";

/** The id of the persona the page shows (client: shared/api/open-persona.ts). */
const PERSONA_HEADER = "x-persona";

type FetchStarted = FetchSummary | { queued: number } | { started: boolean };

/** One request id per request, shared by the outer app and the persona app that answers it. */
const requestIds: WeakMap<Request, string> = new WeakMap();
const sharedRequestId: MiddlewareHandler = requestId({
  generator: (context) => {
    const id: string = requestIds.get(context.req.raw) ?? crypto.randomUUID();
    requestIds.set(context.req.raw, id);
    return id;
  },
});

export type AppOptions = {
  /** Starts a trend fetch of one persona in the background (Node: in process; Cloudflare: a queue). */
  onFetch?: (persona: Container, ids: string[]) => Promise<FetchStarted>;
  fetchProgress?: (persona: Container) => FetchProgress | null;
  /** Works on Autopilot runs of one persona in the background, like onFetch. Left out: before the request is answered. */
  onAutopilot?: (persona: Container, runIds: string[]) => Promise<void>;
  /** Told the matched route pattern of each request (e.g. /api/candidates/:id/results), for request timing logs. */
  onRoute?: (route: string, request?: Request) => void;
};

/** JSON errors for the API; anything unexpected is logged (to the persona's log inside a persona app). */
function errorHandler(log: Log): (error: Error, context: Context) => Response {
  return (error, context) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof DomainError) {
      const status: 400 | 404 | 409 | 503 = { not_found: 404, invalid: 400, conflict: 409, unavailable: 503 }[
        error.code
      ] as 404 | 400 | 409 | 503;
      return context.json({ error: error.message }, status);
    }
    if (error instanceof QuotaExhausted) return context.json({ error: `AI quota used up: ${error.message}` }, 429);
    if (error instanceof ProviderError)
      return context.json({ error: error.service ? `${error.service}: ${error.message}` : error.message }, 502);
    if (error instanceof AuthError) return context.json({ error: error.message }, error.status);
    const reqId: string | undefined = context.res.headers.get("x-request-id") ?? undefined;
    log.error("Unhandled API exception", {
      method: context.req.method,
      path: context.req.path,
      message: error.message,
      ...(reqId ? { requestId: reqId } : {}),
      stack: error.stack?.split("\n").slice(0, 4).join(" | "),
    });
    return context.json(
      {
        error: "Internal server error",
        code: "INTERNAL_SERVER_ERROR",
        ...(reqId ? { requestId: reqId } : {}),
      },
      500,
    );
  };
}

/** Requests whose route was already told (by the persona app, before the outer app sees the answer). */
const routedRequests: WeakSet<Request> = new WeakSet();

/**
 * Tells onRoute the endpoint pattern of each request, once (not a middleware: "use" routes are method ALL).
 * A request refused before it reached a persona's routes (no session) is told as the matched pattern, e.g. "/api/*".
 */
function routeNotifier(onRoute: (route: string, request?: Request) => void): MiddlewareHandler {
  return async (context, next) => {
    await next();
    if (routedRequests.has(context.req.raw)) return;
    const endpoint: Hono["routes"][number] | undefined = matchedRoutes(context)
      .filter((route) => route.method !== "ALL")
      .at(-1);
    routedRequests.add(context.req.raw);
    onRoute(endpoint?.path ?? routePath(context, -1), context.req.raw);
  };
}

/**
 * The HTTP app the web client talks to. The same app runs on Node and on Cloudflare Workers.
 * Without a session only /api/health, /api/auth/*, /api/webhooks/* (signed by the provider), /api/browser/worker/* (the
 * key of the user's extension) and the public link pages (/p/* and the counting of their visits, /api/links/*) answer. Every other /api and /media request is handed to the
 * app of the session's persona (makePersonaApp), which can only reach that persona's data.
 */
export function makeApp(platform: Platform, options: AppOptions = {}): Hono {
  const app: Hono = new Hono();
  app.use("*", securityHeaders());
  app.use("*", async (context, next) => {
    const ip: string | null = platform.clientIp(context);
    const { path, method } = context.req;
    // The extension has a key instead of a cookie: without this it would share the count of its whole network.
    const login: string | undefined = path.startsWith(BROWSER_WORKER_PATH)
      ? context.req.header("authorization")
      : getCookie(context, SESSION_COOKIE);
    const refused: Response | null =
      (await refuseFlood(platform.requestLimiter, ip, path)) ??
      (await refuseBusyUser(platform.userRequestLimiter, login, ip, method, path));
    if (!refused) await next();
    return refused ?? undefined;
  });
  app.use("/api/*", csrfProtection(platform.config.appUrl));
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: MAX_UPLOAD_BYTES,
      onError: (context) => context.json({ error: "Request body is over 25 MB" }, 413),
    }),
  );
  app.use("/api/*", sharedRequestId);
  if (options.onRoute) app.use("*", routeNotifier(options.onRoute));
  app.onError(errorHandler(platform.log));
  // No login: for uptime checks. Says that the app and its database answer, and which commit is live (CI deploys
  // check it, so an old build can never pass as the new one).
  app.get("/api/health", async (context) => {
    await platform.healthCheck();
    return context.json({
      ok: true,
      runtime: platform.runtime,
      ...(platform.config.buildCommit ? { commit: platform.config.buildCommit } : {}),
    });
  });
  accountRoutes(app, {
    accountService: platform.accountService,
    personasService: platform.personasService,
    appUrl: platform.config.appUrl,
    clientIp: platform.clientIp,
    onSignup: (personaId) => platform.onSignup(personaId),
    onNewPersona: (personaId, fromPersonaId) => platform.onNewPersona(personaId, fromPersonaId),
    pendingPosts: (personaId) => platform.pendingPosts(personaId),
    onPersonaDeleted: (personaId) => platform.onPersonaDeleted(personaId),
  });

  webhookRoutes(app, platform);
  browserWorkerRoutes(app, {
    workerOf: (key) => platform.browserWorker(key),
    wrongKey: (context) => platform.throttleService.attempt("browser-key", clientNetwork(platform.clientIp(context))),
  });
  publicLinkRoutes(app, {
    publicLinkPageService: platform.publicLinkPageService,
    sessionCookie: SESSION_COOKIE,
    // A visitor over the limit still sees the page and its links; only the counting stops.
    mayCount: (context) =>
      platform.throttleService.attempt("link-count", clientNetwork(platform.clientIp(context))).then(
        () => true,
        (error) => {
          if (error instanceof AuthError) return false;
          throw error;
        },
      ),
  });

  const personaApps: WeakMap<Container, Hono> = new WeakMap();
  const toPersona: (context: Context) => Promise<Response> = async (context) => {
    const session: SessionInfo | null = await sessionOf(context, platform.accountService);
    if (!session) return context.json({ error: "Please log in" }, 401);
    // The browser says which persona its page shows. Another tab may have opened a different one since: refuse, so a
    // post or a reply never goes out from the wrong persona's accounts.
    const shown: string | undefined = context.req.header(PERSONA_HEADER);
    if (shown && shown !== session.personaId)
      return context.json({ error: "Another persona was opened in another tab.", code: "PERSONA_CHANGED" }, 409);
    const container: Container = await platform.personaContainer(session.personaId, session.keysVersion);
    let personaApp: Hono | undefined = personaApps.get(container);
    if (!personaApp) {
      personaApp = makePersonaApp(container, options);
      personaApps.set(container, personaApp);
    }
    return personaApp.fetch(context.req.raw);
  };
  app.all("/api/*", toPersona);
  app.all("/media/*", toPersona);
  return app;
}

/** The API of one persona. Only makeApp calls it, after checking the session; container belongs to that persona. */
export function makePersonaApp(container: Container, options: AppOptions = {}): Hono {
  const app: Hono = new Hono();
  app.use("/api/*", sharedRequestId);
  if (options.onRoute) app.use("*", routeNotifier(options.onRoute));
  app.onError(errorHandler(container.log));
  socialRoutes(app, container);
  integrationRoutes(app, container);
  browserRoutes(app, container);
  featureRoutes(app, container);
  // Settings and a provider's pause may have been changed by another copy of the app (Cloudflare runs several).
  app.use("/api/*", async (_context, next) => {
    await Promise.all([container.tuningService.refresh(), container.integrations.sync()]);
    await next();
  });
  settingsRoutes(app, container);
  characterRoutes(app, container);
  inboxRoutes(app, container);
  offerRoutes(app, container);
  autopilotRoutes(app, container, async (runIds) => {
    if (options.onAutopilot) return options.onAutopilot(container, runIds);
    for (const runId of runIds) await container.autopilotMakerService.finish(runId, container.log);
  });
  storageRoutes(app, container);
  const { onFetch, fetchProgress } = options;
  trendRoutes(app, container, {
    ...(onFetch ? { onFetch: (ids: string[]): Promise<FetchStarted> => onFetch(container, ids) } : {}),
    ...(fetchProgress ? { fetchProgress: (): FetchProgress | null => fetchProgress(container) } : {}),
  });
  app.post("/api/trends/:id/pick", async (ctx) => {
    const payload: { mediaIndex: number } = await parseBody(ctx, (data) => ({
      mediaIndex: expectOptionalNonNegInt(data, "mediaIndex") ?? 0,
    }));
    return ctx.json(await container.candidatesService.pickFromPost(ctx.req.param("id"), payload.mediaIndex));
  });
  app.get("/api/today", async (ctx) => {
    const [trends, publications, insights] = await Promise.all([
      container.trendsService.list({ maxAgeDays: 2 }),
      container.postsService.list(),
      container.insightsService.listMetrics(),
    ]);
    return ctx.json({ trends, publications, insights });
  });
  app.get("/api/studio", async (ctx) => {
    const [candidates, publications] = await Promise.all([
      container.candidatesService.list(),
      container.postsService.list(),
    ]);
    return ctx.json({ candidates, publications });
  });
  app.get("/api/counts", async (ctx) => ctx.json(await computeCounts(container)));
  studioRoutes(app, container);
  postRoutes(app, container);
  analyticsRoutes(app, container.analyticsService);
  container.watermark?.mount(app, container.candidatesService);
  app.all("/api/*", (context) => context.json({ error: "Not found" }, 404));
  return app;
}
