import type { Hono } from "hono";
import type { PublicationPatch } from "./domain/valueobject/publication-patch";
import type { Container } from "../../server/build";
import { body } from "../shared/infra/config/http";

/** Posts: drafts, checks, sending, and insights of published posts. */
export function postRoutes(app: Hono, c: Container) {
  // Publishing
  app.get("/api/publications", async (ctx) => ctx.json(await c.postsService.list()));
  app.get("/api/posts/view", async (ctx) => {
    const [results, publications, insights] = await Promise.all([
      c.candidatesService.listResults(),
      c.postsService.list(),
      c.insightsService.listMetrics(),
    ]);
    return ctx.json({ results, publications, insights });
  });
  app.post("/api/publications", async (ctx) => ctx.json(await c.postsService.create((await body<{ resultIds: string[] }>(ctx)).resultIds ?? [])));
  app.patch("/api/publications/:id", async (ctx) => ctx.json(await c.postsService.update(ctx.req.param("id"), await body<PublicationPatch>(ctx))));
  app.get("/api/publications/:id/check", async (ctx) => ctx.json(await c.postsService.check(ctx.req.param("id"))));
  app.post("/api/publications/:id/fill/:from{draft|original}", async (ctx) =>
    ctx.json(await c.postsService.fill(ctx.req.param("id"), ctx.req.param("from") as "draft" | "original")));
  app.post("/api/publications/:id/caption", async (ctx) =>
    ctx.json(await c.postsService.draftCaption(ctx.req.param("id"), (await body<{ note?: string }>(ctx)).note ?? "")));
  app.post("/api/publications/:id/submit", async (ctx) => {
    const b = await body<{ mode: "now" | "schedule" | "manual"; scheduledAt?: number }>(ctx);
    return ctx.json(await c.publishingService.submit(ctx.req.param("id"), b.mode, b.scheduledAt ?? null));
  });
  app.post("/api/publications/:id/posted", async (ctx) =>
    ctx.json(await c.publishingService.markPosted(ctx.req.param("id"), (await body<{ permalink?: string }>(ctx)).permalink || null)));
  app.post("/api/publications/:id/unschedule", async (ctx) => ctx.json(await c.publishingService.unschedule(ctx.req.param("id"))));
  app.delete("/api/publications/:id", async (ctx) => {
    await c.postsService.remove(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  // Insights of her posts
  app.get("/api/insights", async (ctx) => ctx.json(await c.insightsService.listMetrics()));
  app.post("/api/insights/collect", async (ctx) => ctx.json({ read: await c.insightsService.collectMetrics() }));
}
