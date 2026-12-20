import type { Hono } from "hono";
import type { AnalyticsService } from "./domain/service/analytics";
import { analyticsPlatforms, type AnalyticsPlatform } from "./domain/valueobject/analytics-post";

const ANALYTICS_ROUTE: string = "/api/analytics/:platform";
const REFRESH_ROUTE: string = ANALYTICS_ROUTE + "/refresh";

function parseAnalyticsPlatform(raw: string | undefined): AnalyticsPlatform | null {
  return analyticsPlatforms.find((platform) => platform === raw) ?? null;
}

export function analyticsRoutes(
  app: Hono,
  analyticsService: AnalyticsService,
  onRefresh?: (platform: AnalyticsPlatform) => Promise<{ queued: number } | { started: boolean }>,
): void {
  app.get(ANALYTICS_ROUTE, async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const platform: AnalyticsPlatform | null = parseAnalyticsPlatform(ctx.req.param("platform"));
    if (!platform) return ctx.json({ error: "Unknown analytics platform." }, 404);
    const cursor: string | undefined = ctx.req.query("cursor");
    if (cursor && cursor.length > 4096) return ctx.json({ error: "Invalid page cursor." }, 400);
    return ctx.json(await analyticsService.page(platform, cursor, ctx.req.query("daily") === "1"));
  });

  app.post(REFRESH_ROUTE, async (ctx) => {
    const platform: AnalyticsPlatform | null = parseAnalyticsPlatform(ctx.req.param("platform"));
    if (!platform) return ctx.json({ error: "Unknown analytics platform." }, 404);
    // Interactive video refreshes return the actual sync result, including provider errors.
    if (onRefresh && (platform === "instagram" || platform === "facebook")) return ctx.json(await onRefresh(platform));
    return ctx.json(await analyticsService.sync(platform));
  });
}
