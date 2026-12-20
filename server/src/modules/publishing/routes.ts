import type { Hono } from "hono";
import type { CandidatesService } from "@/modules/studio";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import { stripUndefined } from "@/modules/shared/domain/util/utils";
import {
  expectEnum,
  expectNullableString,
  expectOptionalEnum,
  expectOptionalEnumArray,
  expectOptionalNullableEnum,
  expectOptionalNullableNumber,
  expectOptionalPosInt,
  expectOptionalString,
  expectOptionalStringArray,
  expectStringArray,
  expectStringOrUndefined,
} from "@/modules/shared/infra/http/request-validators";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { Publication } from "./domain/entity/publication";
import type { InsightsService } from "./domain/service/insights";
import type { PostsService } from "./domain/service/posts";
import type { PublishingService } from "./domain/service/publishing";
import type { MetricsRow } from "./domain/valueobject/metrics-row";
import type { Platform } from "./domain/valueobject/platform";
import type { PublishMode } from "./domain/valueobject/publish-mode";
import { PublicationFormat } from "./domain/valueobject/publication-format";
import type { PublicationPatch } from "./domain/valueobject/publication-patch";

const PUBLISH_MODES: readonly PublishMode[] = ["now", "schedule", "manual"];
const PLATFORMS: readonly Platform[] = ["instagram", "facebook"];
const FORMATS: readonly PublicationFormat[] = Object.values(PublicationFormat);

function parsePublicationPatch(data: JsonObject): PublicationPatch {
  return stripUndefined({
    resultIds: expectOptionalStringArray(data, "resultIds"),
    caption: expectStringOrUndefined(data, "caption"),
    hashtags: expectOptionalStringArray(data, "hashtags"),
    altText: expectStringOrUndefined(data, "altText"),
    locationId: expectNullableString(data, "locationId"),
    collaborators: expectOptionalStringArray(data, "collaborators"),
    platforms: expectOptionalEnumArray(data, "platforms", PLATFORMS),
    mode: expectOptionalEnum(data, "mode", PUBLISH_MODES),
    format: expectOptionalNullableEnum(data, "format", FORMATS),
    scheduledAt: expectOptionalNullableNumber(data, "scheduledAt"),
  }) as PublicationPatch;
}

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
  app.post(
    "/api/publications",
    jsonBody((data) => ({ resultIds: expectStringArray(data, "resultIds") })),
    async (ctx) => ctx.json(await container.postsService.create(ctx.req.valid("json").resultIds)),
  );
  app.patch("/api/publications/:id", jsonBody(parsePublicationPatch), async (ctx) =>
    ctx.json(await container.postsService.update(ctx.req.param("id"), ctx.req.valid("json"))),
  );
  app.get("/api/publications/:id/check", async (ctx) =>
    ctx.json(await container.postsService.check(ctx.req.param("id"))),
  );
  app.post("/api/publications/:id/fill/:from{draft|original}", async (ctx) =>
    ctx.json(await container.postsService.fill(ctx.req.param("id"), ctx.req.param("from") as "draft" | "original")),
  );
  app.post("/api/publications/:id/caption", async (ctx) => {
    const payload: { note: string } = await parseBody(ctx, (data) => ({ note: expectOptionalString(data, "note") }));
    return ctx.json(await container.postsService.draftCaption(ctx.req.param("id"), payload.note));
  });
  app.post(
    "/api/publications/:id/submit",
    jsonBody((data) => ({
      mode: expectEnum(data, "mode", PUBLISH_MODES),
      scheduledAt: expectOptionalPosInt(data, "scheduledAt"),
    })),
    async (ctx) => {
      const payload: { mode: PublishMode; scheduledAt: number | null } = ctx.req.valid("json");
      return ctx.json(await container.publishingService.submit(ctx.req.param("id"), payload.mode, payload.scheduledAt));
    },
  );
  app.post("/api/publications/:id/posted", async (ctx) => {
    const payload: { permalink: string | null } = await parseBody(ctx, (data) => ({
      permalink: expectNullableString(data, "permalink") || null,
    }));
    return ctx.json(await container.publishingService.markPosted(ctx.req.param("id"), payload.permalink));
  });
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
