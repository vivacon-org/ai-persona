import type { Hono } from "hono";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import {
  expectBoolean,
  expectEnum,
  expectOptionalBoolean,
  expectOptionalString,
} from "@/modules/shared/infra/http/request-validators";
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
  app.post(
    "/api/sources",
    jsonBody((data) => ({
      kind: expectEnum(data, "kind", ["account", "hashtag"] as const),
      name: expectOptionalString(data, "name"),
    })),
    async (ctx) => {
      const payload: { kind: "account" | "hashtag"; name: string } = ctx.req.valid("json");
      const source: Source = await container.sourcesService.add(payload.kind, payload.name);
      if (source.active && source.lastFetchedAt === null && opts.onFetch) await opts.onFetch([source.id]);
      return ctx.json(source);
    },
  );
  app.patch(
    "/api/sources/:id",
    jsonBody((data) => ({ active: expectBoolean(data, "active") })),
    async (ctx) => {
      await container.sourcesService.setActive(ctx.req.param("id"), ctx.req.valid("json").active);
      return ctx.json({ ok: true });
    },
  );
  app.delete("/api/sources/:id", async (ctx) => {
    return ctx.json(await container.sourcesService.remove(ctx.req.param("id")));
  });

  // Trends
  app.post("/api/trends/clear", async (ctx) => ctx.json(await container.trendFetchService.clear()));
  app.post("/api/trends/more", async (ctx) => {
    const payload: { source: string | undefined } = await parseBody(ctx, (data) => ({
      source: expectOptionalString(data, "source") || undefined,
    }));
    return ctx.json(await container.trendFetchService.loadMore(payload.source));
  });
  app.get("/api/trends/progress", (ctx) => ctx.json(opts.fetchProgress?.() ?? { running: false }));
  // Refresh reads only sources not read in the last 15 min; {all: true} (Start fresh) reads every active source.
  app.post("/api/trends/fetch", async (ctx) => {
    const payload: { all: boolean } = await parseBody(ctx, (data) => ({
      all: expectOptionalBoolean(data, "all"),
    }));
    const mode: "all" | "refresh" = payload.all ? "all" : "refresh";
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
  app.post("/api/trends/:id/skip", async (ctx) => {
    await container.trendsService.setStatus(ctx.req.param("id"), PostStatus.SKIPPED);
    return ctx.json({ ok: true });
  });
  app.post("/api/trends/:id/unskip", async (ctx) => {
    await container.trendsService.setStatus(ctx.req.param("id"), PostStatus.NEW);
    return ctx.json({ ok: true });
  });
}
