import type { Hono } from "hono";
import type { DashboardService } from "./domain/service/dashboard";

export function dashboardRoutes(app: Hono, dashboardService: DashboardService): void {
  app.get("/api/dashboard/:platform", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const platform: string = ctx.req.param("platform");
    if (platform === "tiktok") return ctx.json({ posts: [], next: null });
    if (platform !== "instagram" && platform !== "facebook" && platform !== "youtube")
      return ctx.json({ error: "Unknown dashboard platform." }, 404);
    const cursor: string | undefined = ctx.req.query("cursor");
    if (cursor && cursor.length > 4096) return ctx.json({ error: "Invalid page cursor." }, 400);
    return ctx.json(await dashboardService.page(platform, cursor));
  });
}
