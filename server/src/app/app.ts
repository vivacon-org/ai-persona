import { Hono } from "hono";
import { matchedRoutes, routePath } from "hono/route";
import { DomainError } from "../modules/shared/domain/valueobject/domain-error";
import { QuotaExhausted } from "../modules/shared/domain/valueobject/quota-exhausted";
import { MetaError } from "../modules/shared/infra/client/meta-error";
import type { FetchProgress, FetchSummary } from "../modules/trends";
import type { Container } from "./build";
import { AuthError } from "../modules/settings/domain/valueobject/auth-error";
import { authRoutes } from "../modules/settings/auth-routes";
import { imageRepairRoutes } from "../image-repair/image-repair";
import { postRoutes } from "../modules/publishing/routes";
import { settingsRoutes } from "../modules/settings/routes";
import { studioRoutes } from "../modules/studio/routes";
import { trendRoutes } from "../modules/trends/routes";

export interface AppOptions {
  /** Starts a trend fetch in the background (Node: in process; Cloudflare: a queue). */
  onFetch?: (ids: string[]) => Promise<FetchSummary | { queued: number } | { started: boolean }>;
  fetchProgress?: () => FetchProgress | null;
  /** Told the matched route pattern of each request (e.g. /api/candidates/:id/results), for request timing logs. */
  onRoute?: (route: string) => void;
}

/** JSON API used by the web client. The same app runs on Node and on Cloudflare Workers. Routes live in routes/, one file per screen. */
export function makeApp(c: Container, opts: AppOptions = {}) {
  const app = new Hono();
  if (opts.onRoute) {
    const tell = opts.onRoute;
    app.use("*", async (ctx, next) => {
      await next();
      // The endpoint, not a middleware ("/api/*", registered with use: method ALL), e.g. /api/publications/:id/check
      const endpoint = matchedRoutes(ctx).filter((r) => r.method !== "ALL").at(-1);
      tell(endpoint?.path ?? routePath(ctx, -1));
    });
  }
  app.onError((err, ctx) => {
    if (err instanceof DomainError) {
      const status = { not_found: 404, invalid: 400, conflict: 409, unavailable: 503 }[err.code] as 404 | 400 | 409 | 503;
      return ctx.json({ error: err.message }, status);
    }
    if (err instanceof QuotaExhausted) return ctx.json({ error: `AI quota used up: ${err.message}` }, 429);
    if (err instanceof MetaError) return ctx.json({ error: `Meta: ${err.message}` }, 502);
    if (err instanceof AuthError) return ctx.json({ error: err.message }, err.status);
    c.log.error(`${ctx.req.method} ${ctx.req.path}: ${err.message}`, { stack: err.stack?.split("\n").slice(0, 4).join(" | ") });
    return ctx.json({ error: err.message || "Server error" }, 500);
  });
  // No login: for uptime checks. Says that the app and its database answer, and which commit is live (CI deploys
  // check it, so an old build can never pass as the new one).
  app.get("/api/health", async (ctx) => {
    await c.db.get("SELECT 1");
    return ctx.json({ ok: true, runtime: c.runtime, ...(c.config.buildCommit ? { commit: c.config.buildCommit } : {}) });
  });
  authRoutes(app, c); // its guard protects everything registered after it
  imageRepairRoutes(app); // image repair needs only the authenticated request and its pixel data
  // Settings and the Meta pause may have been changed by another copy of the app (Cloudflare runs several).
  app.use("/api/*", async (_ctx, next) => {
    await Promise.all([c.tuning.refresh(), c.meta.sync()]);
    await next();
  });
  settingsRoutes(app, c);
  trendRoutes(app, c, opts);
  studioRoutes(app, c);
  postRoutes(app, c);
  c.watermark?.mount(app);
  app.all("/api/*", (ctx) => ctx.json({ error: "Not found" }, 404));
  return app;
}
