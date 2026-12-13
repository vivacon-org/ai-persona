import type { Hono } from "hono";
import type { Container } from "../../app/build";
import { DomainError } from "../shared/domain/valueobject/domain-error";
import { PostStatus } from "./domain/valueobject/post-status";
import { body } from "../shared/infra/config/http";

/** Watched sources and the Trends list (fetch, load more, pick, skip). */
import type { FetchProgress } from "./domain/valueobject/fetch-progress";
import type { FetchSummary } from "./domain/valueobject/fetch-summary";

export function trendRoutes(
  app: Hono,
  c: Container,
  opts: { onFetch?: (ids: string[]) => Promise<FetchSummary | { queued: number } | { started: boolean }>; fetchProgress?: () => FetchProgress | null },
) {
  // Sources
  app.get("/api/sources", async (ctx) => ctx.json(await c.sourcesService.list()));
  app.post("/api/sources", async (ctx) => {
    const b = await body<{ kind: "account" | "hashtag"; name: string }>(ctx);
    if (b.kind !== "account" && b.kind !== "hashtag") throw new DomainError("kind must be account or hashtag");
    const s = await c.sourcesService.add(b.kind, String(b.name ?? ""));
    if (s.active && s.lastFetchedAt === null && opts.onFetch) await opts.onFetch([s.id]);
    return ctx.json(s);
  });
  app.patch("/api/sources/:id", async (ctx) => {
    await c.sourcesService.setActive(ctx.req.param("id"), !!(await body<{ active: boolean }>(ctx)).active);
    return ctx.json({ ok: true });
  });
  app.delete("/api/sources/:id", async (ctx) => {
    return ctx.json(await c.sourcesService.remove(ctx.req.param("id")));
  });

  // Trends
  app.post("/api/trends/clear", async (ctx) => ctx.json(await c.trendFetchService.clear()));
  app.post("/api/trends/more", async (ctx) =>
    ctx.json(await c.trendFetchService.loadMore((await body<{ source?: string }>(ctx)).source || undefined)));
  app.get("/api/trends/progress", (ctx) => ctx.json(opts.fetchProgress?.() ?? { running: false }));
  // Refresh reads only sources not read in the last 15 min; {all: true} (Start fresh) reads every active source.
  app.post("/api/trends/fetch", async (ctx) => {
    const mode = (await body<{ all?: boolean }>(ctx)).all ? "all" : "refresh";
    const ids = await c.trendFetchService.fetchPlan(mode, c.meta.usage >= 75);
    if (!ids.length) return ctx.json({ started: false, skipped: true });
    return ctx.json(opts.onFetch ? await opts.onFetch(ids) : await c.trendFetchService.fetchAll(undefined, undefined, ids));
  });
  app.get("/api/trends", async (ctx) => {
    const q = ctx.req.query();
    return ctx.json(await c.trendsService.list({
      ...(q.days ? { maxAgeDays: Number(q.days) } : {}),
      ...(q.source ? { sourceId: q.source } : {}),
      ...(q.type ? { type: q.type as "image" | "carousel" | "video" } : {}),
    }));
  });
  app.get("/api/trends/view", async (ctx) => {
    const q = ctx.req.query();
    const [sources, trends] = await Promise.all([
      c.sourcesService.list(),
      c.trendsService.list({
        ...(q.days ? { maxAgeDays: Number(q.days) } : {}),
        ...(q.source ? { sourceId: q.source } : {}),
        ...(q.type ? { type: q.type as "image" | "carousel" | "video" } : {}),
      }),
    ]);
    return ctx.json({ sources, trends });
  });
  app.get("/api/today", async (ctx) => {
    const [trends, publications, insights] = await Promise.all([
      c.trendsService.list({ maxAgeDays: 2 }),
      c.postsService.list(),
      c.insightsService.listMetrics(),
    ]);
    return ctx.json({ trends, publications, insights });
  });
  app.post("/api/trends/:id/pick", async (ctx) => {
    const b = await body<{ mediaIndex?: number }>(ctx);
    return ctx.json(await c.trendsService.pick(ctx.req.param("id"), b.mediaIndex ?? 0));
  });
  app.post("/api/trends/:id/skip", async (ctx) => {
    await c.trendsService.setStatus(ctx.req.param("id"), PostStatus.SKIPPED);
    return ctx.json({ ok: true });
  });
  app.post("/api/trends/:id/unskip", async (ctx) => {
    await c.trendsService.setStatus(ctx.req.param("id"), PostStatus.NEW);
    return ctx.json({ ok: true });
  });
}
