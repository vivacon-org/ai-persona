import type { Hono } from "hono";
import type { InsightsService, PostsService } from "../publishing";
import { DomainError } from "../shared/domain/valueobject/domain-error";
import { body } from "../shared/infra/config/http";
import type { Source } from "./domain/entity/source";
import type { SourcesService } from "./domain/service/sources";
import type { TrendFetcher } from "./domain/service/trend-fetcher";
import type { TrendsService } from "./domain/service/trends";
import type { FetchProgress } from "./domain/valueobject/fetch-progress";
import type { FetchSummary } from "./domain/valueobject/fetch-summary";
import { PostStatus } from "./domain/valueobject/post-status";
import type { RankedPost } from "./domain/valueobject/ranked-post";

export type TrendRoutesDeps = {
  sourcesService: SourcesService;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
  postsService: PostsService;
  insightsService: InsightsService;
  metaClient: { readonly usage: number };
};

export function trendRoutes(
  app: Hono,
  container: TrendRoutesDeps,
  opts: {
    onFetch?: (ids: string[]) => Promise<FetchSummary | { queued: number } | { started: boolean }>;
    fetchProgress?: () => FetchProgress | null;
  },
) {
  // Sources
  app.get("/api/sources", async (ctx) => ctx.json(await container.sourcesService.list()));
  app.post("/api/sources", async (ctx) => {
    const payload: { kind: "account" | "hashtag"; name: string } = await body<{
      kind: "account" | "hashtag";
      name: string;
    }>(ctx);
    if (payload.kind !== "account" && payload.kind !== "hashtag")
      throw new DomainError("kind must be account or hashtag");
    const source: Source = await container.sourcesService.add(
      payload.kind,
      String(payload.name ?? ""),
    );
    if (source.active && source.lastFetchedAt === null && opts.onFetch) await opts.onFetch([source.id]);
    return ctx.json(source);
  });
  app.patch("/api/sources/:id", async (ctx) => {
    await container.sourcesService.setActive(ctx.req.param("id"), !!(await body<{ active: boolean }>(ctx)).active);
    return ctx.json({ ok: true });
  });
  app.delete("/api/sources/:id", async (ctx) => {
    return ctx.json(await container.sourcesService.remove(ctx.req.param("id")));
  });

  // Trends
  app.post("/api/trends/clear", async (ctx) => ctx.json(await container.trendFetchService.clear()));
  app.post("/api/trends/more", async (ctx) =>
    ctx.json(await container.trendFetchService.loadMore((await body<{ source?: string }>(ctx)).source || undefined)),
  );
  app.get("/api/trends/progress", (ctx) => ctx.json(opts.fetchProgress?.() ?? { running: false }));
  // Refresh reads only sources not read in the last 15 min; {all: true} (Start fresh) reads every active source.
  app.post("/api/trends/fetch", async (ctx) => {
    const mode: "all" | "refresh" = (await body<{ all?: boolean }>(ctx)).all ? "all" : "refresh";
    const ids: string[] = await container.trendFetchService.fetchPlan(mode, container.metaClient.usage >= 75);
    if (!ids.length) return ctx.json({ started: false, skipped: true });
    return ctx.json(
      opts.onFetch ? await opts.onFetch(ids) : await container.trendFetchService.fetchAll(undefined, undefined, ids),
    );
  });
  app.get("/api/trends", async (ctx) => {
    const query: Record<string, string | undefined> = ctx.req.query();
    return ctx.json(
      await container.trendsService.list({
        ...(query.days ? { maxAgeDays: Number(query.days) } : {}),
        ...(query.source ? { sourceId: query.source } : {}),
        ...(query.type ? { type: query.type as "image" | "carousel" | "video" } : {}),
      }),
    );
  });
  app.get("/api/trends/view", async (ctx) => {
    const query: Record<string, string | undefined> = ctx.req.query();
    const [sources, trends]: [Source[], RankedPost[]] = await Promise.all([
      container.sourcesService.list(),
      container.trendsService.list({
        ...(query.days ? { maxAgeDays: Number(query.days) } : {}),
        ...(query.source ? { sourceId: query.source } : {}),
        ...(query.type ? { type: query.type as "image" | "carousel" | "video" } : {}),
      }),
    ]);
    return ctx.json({ sources, trends });
  });
  app.get("/api/today", async (ctx) => {
    const [trends, publications, insights]: [
      RankedPost[],
      Awaited<ReturnType<PostsService["list"]>>,
      Awaited<ReturnType<InsightsService["listMetrics"]>>,
    ] = await Promise.all([
      container.trendsService.list({ maxAgeDays: 2 }),
      container.postsService.list(),
      container.insightsService.listMetrics(),
    ]);
    return ctx.json({ trends, publications, insights });
  });
  app.post("/api/trends/:id/pick", async (ctx) => {
    const payload: { mediaIndex?: number } = await body<{ mediaIndex?: number }>(ctx);
    return ctx.json(await container.trendsService.pick(ctx.req.param("id"), payload.mediaIndex ?? 0));
  });
  app.post("/api/trends/:id/skip", async (ctx) => {
    await container.trendsService.setStatus(ctx.req.param("id"), PostStatus.SKIPPED);
    return ctx.json({ ok: true });
  });
  app.post("/api/trends/:id/unskip", async (ctx) => {
    await container.trendsService.setStatus(ctx.req.param("id"), PostStatus.NEW);
    return ctx.json({ ok: true });
  });
}
