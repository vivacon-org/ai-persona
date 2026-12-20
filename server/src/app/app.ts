import { Hono } from "hono";
import { matchedRoutes, routePath } from "hono/route";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import { YoutubeError } from "@/modules/shared/infra/client/youtube-error";
import { MetaError } from "@/modules/shared/infra/client/meta-error";
import { body } from "@/modules/shared/infra/config/http";
import type { FetchProgress, FetchSummary } from "@/modules/trends";
import type { Container } from "./build";
import { computeCounts } from "./pipeline-counts";
import { AuthError } from "@/modules/settings/domain/valueobject/auth-error";
import { authRoutes } from "@/modules/settings/auth-routes";
import { postRoutes } from "@/modules/publishing/routes";
import { analyticsRoutes } from "@/modules/publishing/analytics-routes";
import { settingsRoutes } from "@/modules/settings/routes";
import { socialRoutes } from "@/modules/settings/social-routes";
import { studioRoutes } from "@/modules/studio/routes";
import { trendRoutes } from "@/modules/trends/routes";

export type AppOptions = {
  /** Starts a trend fetch in the background (Node: in process; Cloudflare: a queue). */
  onFetch?: (ids: string[]) => Promise<FetchSummary | { queued: number } | { started: boolean }>;
  fetchProgress?: () => FetchProgress | null;
  /** Starts an analytics sync for one platform in the background (Node: in process; Cloudflare: a queue). */
  onAnalyticsRefresh?: (
    platform: import("@/modules/publishing/domain/valueobject/analytics-post").AnalyticsPlatform,
  ) => Promise<{ queued: number } | { started: boolean }>;
  /** Told the matched route pattern of each request (e.g. /api/candidates/:id/results), for request timing logs. */
  onRoute?: (route: string) => void;
};

/** JSON API used by the web client. The same app runs on Node and on Cloudflare Workers. Routes live in routes/, one file per screen. */
export function makeApp(container: Container, options: AppOptions = {}) {
  const app: import("hono").Hono = new Hono();
  if (options.onRoute) {
    const notifyRoute: (route: string) => void = options.onRoute;
    app.use("*", async (context, next) => {
      await next();
      // The endpoint, not a middleware ("/api/*", registered with use: method ALL), e.g. /api/publications/:id/check
      const endpoint: import("hono").Hono["routes"][number] | undefined = matchedRoutes(context)
        .filter((route) => route.method !== "ALL")
        .at(-1);
      notifyRoute(endpoint?.path ?? routePath(context, -1));
    });
  }
  app.onError((error, context) => {
    if (error instanceof DomainError) {
      const status: 400 | 404 | 409 | 503 = { not_found: 404, invalid: 400, conflict: 409, unavailable: 503 }[
        error.code
      ] as 404 | 400 | 409 | 503;
      return context.json({ error: error.message }, status);
    }
    if (error instanceof QuotaExhausted) return context.json({ error: `AI quota used up: ${error.message}` }, 429);
    if (error instanceof YoutubeError) return context.json({ error: error.message }, 502);
    if (error instanceof MetaError) return context.json({ error: `Meta: ${error.message}` }, 502);
    if (error instanceof AuthError) return context.json({ error: error.message }, error.status);
    container.log.error(`${context.req.method} ${context.req.path}: ${error.message}`, {
      stack: error.stack?.split("\n").slice(0, 4).join(" | "),
    });
    return context.json({ error: error.message || "Server error" }, 500);
  });
  // No login: for uptime checks. Says that the app and its database answer, and which commit is live (CI deploys
  // check it, so an old build can never pass as the new one).
  app.get("/api/health", async (context) => {
    await container.healthCheck();
    return context.json({
      ok: true,
      runtime: container.runtime,
      ...(container.config.buildCommit ? { commit: container.config.buildCommit } : {}),
    });
  });
  authRoutes(app, container); // its guard protects everything registered after it
  socialRoutes(app, container);
  // Settings and the Meta pause may have been changed by another copy of the app (Cloudflare runs several).
  app.use("/api/*", async (_context, next) => {
    await Promise.all([container.tuningService.refresh(), container.metaClient.sync()]);
    await next();
  });
  settingsRoutes(app, container);
  trendRoutes(app, container, options);
  app.post("/api/trends/:id/pick", async (ctx) => {
    const payload: { mediaIndex?: number } = await body<{ mediaIndex?: number }>(ctx);
    return ctx.json(await container.candidatesService.pickFromPost(ctx.req.param("id"), payload.mediaIndex ?? 0));
  });
  app.get("/api/today", async (ctx) => {
    const [trends, publications, insights]: [
      Awaited<ReturnType<typeof container.trendsService.list>>,
      Awaited<ReturnType<typeof container.postsService.list>>,
      Awaited<ReturnType<typeof container.insightsService.listMetrics>>,
    ] = await Promise.all([
      container.trendsService.list({ maxAgeDays: 2 }),
      container.postsService.list(),
      container.insightsService.listMetrics(),
    ]);
    return ctx.json({ trends, publications, insights });
  });
  app.get("/api/studio", async (ctx) => {
    const [candidates, publications]: [
      Awaited<ReturnType<typeof container.candidatesService.list>>,
      Awaited<ReturnType<typeof container.postsService.list>>,
    ] = await Promise.all([container.candidatesService.list(), container.postsService.list()]);
    return ctx.json({ candidates, publications });
  });
  app.get("/api/counts", async (ctx) => ctx.json(await computeCounts(container)));
  studioRoutes(app, container);
  postRoutes(app, container);
  analyticsRoutes(app, container.analyticsService, options.onAnalyticsRefresh);
  container.watermark?.mount(app);
  app.all("/api/*", (context) => context.json({ error: "Not found" }, 404));
  return app;
}
