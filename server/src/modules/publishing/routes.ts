import type { Hono } from "hono";
import type { CandidatesService } from "@/modules/studio";
import { body } from "@/modules/shared/infra/config/http";
import type { Publication } from "./domain/entity/publication";
import type { InsightsService } from "./domain/service/insights";
import type { PostsService } from "./domain/service/posts";
import type { PublishingService } from "./domain/service/publishing";
import type { MetricsRow } from "./domain/valueobject/metrics-row";
import type { PublicationPatch } from "./domain/valueobject/publication-patch";

export type PostRoutesDeps = {
  postsService: PostsService;
  publishingService: PublishingService;
  insightsService: InsightsService;
  candidatesService: CandidatesService;
};

/** Posts: drafts, checks, sending, and insights of published posts. */
export function postRoutes(app: Hono, container: PostRoutesDeps) {
  // Publishing
  app.get("/api/publications", async (ctx) => ctx.json(await container.postsService.list()));
  app.get("/api/posts/view", async (ctx) => {
    const [results, publications, insights]: [
      Awaited<ReturnType<CandidatesService["listResults"]>>,
      Publication[],
      MetricsRow[],
    ] = await Promise.all([
      container.candidatesService.listResults(),
      container.postsService.list(),
      container.insightsService.listMetrics(),
    ]);
    return ctx.json({ results, publications, insights });
  });
  app.post("/api/publications", async (ctx) =>
    ctx.json(await container.postsService.create((await body<{ resultIds: string[] }>(ctx)).resultIds ?? [])),
  );
  app.patch("/api/publications/:id", async (ctx) =>
    ctx.json(await container.postsService.update(ctx.req.param("id"), await body<PublicationPatch>(ctx))),
  );
  app.get("/api/publications/:id/check", async (ctx) =>
    ctx.json(await container.postsService.check(ctx.req.param("id"))),
  );
  app.post("/api/publications/:id/fill/:from{draft|original}", async (ctx) =>
    ctx.json(await container.postsService.fill(ctx.req.param("id"), ctx.req.param("from") as "draft" | "original")),
  );
  app.post("/api/publications/:id/caption", async (ctx) =>
    ctx.json(
      await container.postsService.draftCaption(ctx.req.param("id"), (await body<{ note?: string }>(ctx)).note ?? ""),
    ),
  );
  app.post("/api/publications/:id/submit", async (ctx) => {
    const payload: { mode: "now" | "schedule" | "manual"; scheduledAt?: number } = await body<{
      mode: "now" | "schedule" | "manual";
      scheduledAt?: number;
    }>(ctx);
    return ctx.json(
      await container.publishingService.submit(ctx.req.param("id"), payload.mode, payload.scheduledAt ?? null),
    );
  });
  app.post("/api/publications/:id/posted", async (ctx) =>
    ctx.json(
      await container.publishingService.markPosted(
        ctx.req.param("id"),
        (await body<{ permalink?: string }>(ctx)).permalink || null,
      ),
    ),
  );
  app.post("/api/publications/:id/unschedule", async (ctx) =>
    ctx.json(await container.publishingService.unschedule(ctx.req.param("id"))),
  );
  app.delete("/api/publications/:id", async (ctx) => {
    await container.postsService.remove(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  // Insights of her posts
  app.get("/api/insights", async (ctx) => ctx.json(await container.insightsService.listMetrics()));
  app.post("/api/insights/collect", async (ctx) =>
    ctx.json({ read: await container.insightsService.collectMetrics() }),
  );
}
