import type { Context, Hono } from "hono";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import {
  expectBoolean,
  expectEnum,
  expectOptionalBoolean,
  expectOptionalString,
  expectOptionalStringArray,
} from "@/modules/shared/infra/http/request-validators";
import type { Source } from "./domain/entity/source";
import type { SourcesService } from "./domain/service/sources";
import type { TrendFetcher } from "./domain/service/trend-fetcher";
import type { TrendsService } from "./domain/service/trends";
import type { FetchProgress } from "./domain/valueobject/fetch-progress";
import type { FetchSummary } from "./domain/valueobject/fetch-summary";
import { PostStatus } from "./domain/valueobject/post-status";

export type TrendRoutesDeps = {
  sourcesService: SourcesService;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
};

export function trendRoutes(
  app: Hono,
  container: TrendRoutesDeps,
  opts: {
    onFetch?: (ids: string[]) => Promise<FetchSummary | { queued: number } | { started: boolean }>;
    fetchProgress?: () => FetchProgress | null;
  },
): void {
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
  const sourceFiltersOf = (ctx: Context): string[] =>
    (ctx.req.queries("source") ?? [])
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter(Boolean);

  app.post("/api/trends/clear", async (ctx) => ctx.json(await container.trendFetchService.clear()));
  app.post("/api/trends/more", async (ctx) => {
    const payload = await parseBody(ctx, (data) => ({
      source: expectOptionalString(data, "source") || undefined,
      sources: expectOptionalStringArray(data, "sources"),
    }));
    const filter = payload.sources?.length ? payload.sources : payload.source;
    return ctx.json(await container.trendFetchService.loadMore(filter));
  });
  app.get("/api/trends/progress", (ctx) => ctx.json(opts.fetchProgress?.() ?? { running: false }));
  // Refresh reads only sources not read in the last 15 min; {all: true} (Start fresh) reads every active source.
  app.post("/api/trends/fetch", async (ctx) => {
    const payload: { all: boolean } = await parseBody(ctx, (data) => ({
      all: expectOptionalBoolean(data, "all"),
    }));
    const mode: "all" | "refresh" = payload.all ? "all" : "refresh";
    const ids: string[] = await container.trendFetchService.fetchPlan(mode);
    if (!ids.length) return ctx.json({ started: false, skipped: true });
    return ctx.json(
      opts.onFetch ? await opts.onFetch(ids) : await container.trendFetchService.fetchAll(undefined, undefined, ids),
    );
  });
  app.get("/api/trends", async (ctx) => {
    const query: Record<string, string | undefined> = ctx.req.query();
    const sourceIds = sourceFiltersOf(ctx);
    return ctx.json(
      await container.trendsService.list({
        ...(query.days ? { maxAgeDays: Number(query.days) } : {}),
        ...(sourceIds.length ? { sourceIds } : {}),
        ...(query.type ? { type: query.type as "image" | "carousel" | "video" } : {}),
      }),
    );
  });
  app.get("/api/trends/view", async (ctx) => {
    const query: Record<string, string | undefined> = ctx.req.query();
    const sourceIds = sourceFiltersOf(ctx);
    const [sources, trends] = await Promise.all([
      container.sourcesService.list(),
      container.trendsService.list({
        ...(query.days ? { maxAgeDays: Number(query.days) } : {}),
        ...(sourceIds.length ? { sourceIds } : {}),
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
