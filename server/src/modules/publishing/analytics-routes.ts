import type { Hono } from "hono";
import type { AnalyticsService } from "./domain/service/analytics";
import type { AnalyticsPlatform } from "./domain/valueobject/analytics-post";

function parseAnalyticsPlatform(raw: string): AnalyticsPlatform | null {
  return raw === "instagram" || raw === "facebook" || raw === "youtube" ? raw : null;
}

export function analyticsRoutes(
  app: Hono,
  analyticsService: AnalyticsService,
  onRefresh?: (platform: AnalyticsPlatform) => Promise<{ queued: number } | { started: boolean }>,
): void {
  app.get("/api/analytics/:platform", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const raw: string = ctx.req.param("platform");
    if (raw === "tiktok") return ctx.json({ posts: [], next: null });
    const platform: AnalyticsPlatform | null = parseAnalyticsPlatform(raw);
    if (!platform) return ctx.json({ error: "Unknown analytics platform." }, 404);
    const cursor: string | undefined = ctx.req.query("cursor");
    if (cursor && cursor.length > 4096) return ctx.json({ error: "Invalid page cursor." }, 400);
    return ctx.json(await analyticsService.page(platform, cursor));
  });

  app.post("/api/analytics/:platform/refresh", async (ctx) => {
    const raw: string = ctx.req.param("platform");
    if (raw === "tiktok") return ctx.json({ queued: 0, skipped: true });
    const platform: AnalyticsPlatform | null = parseAnalyticsPlatform(raw);
    if (!platform) return ctx.json({ error: "Unknown analytics platform." }, 404);
    if (onRefresh) return ctx.json(await onRefresh(platform));
    return ctx.json(await analyticsService.sync(platform));
  });
}
