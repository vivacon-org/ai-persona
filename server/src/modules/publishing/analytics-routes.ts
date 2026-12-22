import type { Hono } from "hono";
import type { AnalyticsService } from "./domain/service/analytics";
import type { AnalyticsView } from "./domain/valueobject/analytics-post";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import type { Platform } from "./domain/valueobject/platform";

const ANALYTICS_BASE: string = "/api/analytics";
const ANALYTICS_ROUTE: string = ANALYTICS_BASE + "/:platform";
const REFRESH_ROUTE: string = ANALYTICS_ROUTE + "/refresh";
const MAX_CURSOR_LENGTH: number = 4096;
type RefreshResult = { platform: Platform } & ({ page: AnalyticsView } | { error: string });

export function analyticsRoutes(app: Hono, analyticsService: AnalyticsService): void {
  app.get(ANALYTICS_ROUTE, async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const platform: Platform = ctx.req.param("platform") ?? "";
    if (!analyticsService.offers(platform)) return ctx.json({ error: "Unknown analytics platform." }, 404);
    const cursor: string | undefined = ctx.req.query("cursor");
    if (cursor && cursor.length > MAX_CURSOR_LENGTH) return ctx.json({ error: "Invalid page cursor." }, 400);
    return ctx.json(await analyticsService.page(platform, cursor, ctx.req.query("daily") === "1"));
  });

  app.post(ANALYTICS_BASE + "/refresh", async (ctx) => {
    const daily: boolean = ctx.req.query("daily") === "1";
    const results: RefreshResult[] = await Promise.all(
      (await analyticsService.readyPlatforms()).map(async (platform): Promise<RefreshResult> => {
        try {
          await analyticsService.sync(platform, "replace");
          return { platform, page: await analyticsService.page(platform, undefined, daily) };
        } catch (error) {
          const message: string =
            error instanceof DomainError || error instanceof ProviderError ? error.message : "Internal server error";
          return { platform, error: message };
        }
      }),
    );
    return ctx.json({ results });
  });

  app.post(REFRESH_ROUTE, async (ctx) => {
    const platform: Platform = ctx.req.param("platform") ?? "";
    if (!analyticsService.offers(platform)) return ctx.json({ error: "Unknown analytics platform." }, 404);
    return ctx.json(await analyticsService.sync(platform, "replace"));
  });
}
