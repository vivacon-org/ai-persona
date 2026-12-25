import type { Hono } from "hono";
import type { CandidatesService } from "@/modules/studio";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import { stripUndefined } from "@/modules/shared/domain/util/utils";
import {
  expectBoolean,
  expectEnum,
  expectNullableString,
  expectOptionalEnum,
  expectOptionalNullableEnum,
  expectOptionalNullableNumber,
  expectOptionalPosInt,
  expectOptionalString,
  expectOptionalStringArray,
  expectString,
  expectStringArray,
  expectStringOrUndefined,
} from "@/modules/shared/infra/http/request-validators";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { InsightsService } from "./domain/service/insights";
import type { PostsService } from "./domain/service/posts";
import type { PublishingService } from "./domain/service/publishing";
import type { PublishMode } from "./domain/valueobject/publish-mode";
import { PublicationFormat } from "./domain/valueobject/publication-format";
import type { PublicationPatch } from "./domain/valueobject/publication-patch";

const PUBLISH_MODES: readonly PublishMode[] = ["now", "schedule", "manual"];
const FORMATS: readonly PublicationFormat[] = Object.values(PublicationFormat);

function parsePublicationPatch(data: JsonObject): PublicationPatch {
  return stripUndefined({
    resultIds: expectOptionalStringArray(data, "resultIds"),
    caption: expectStringOrUndefined(data, "caption"),
    hashtags: expectOptionalStringArray(data, "hashtags"),
    altText: expectStringOrUndefined(data, "altText"),
    locationId: expectNullableString(data, "locationId"),
    collaborators: expectOptionalStringArray(data, "collaborators"),
    aiLabel: data.aiLabel === undefined ? undefined : expectBoolean(data, "aiLabel"),
    paidPartnership: data.paidPartnership === undefined ? undefined : expectBoolean(data, "paidPartnership"),
    offerId: expectNullableString(data, "offerId"),
    platforms: expectOptionalStringArray(data, "platforms"),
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
export function postRoutes(app: Hono, container: PostRoutesDeps): void {
  // Publishing
  app.get("/api/publications", async (ctx) => ctx.json(await container.postsService.list()));
  app.get("/api/posts/view", async (ctx) => {
    const [results, publications, insights] = await Promise.all([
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
  app.post(
    "/api/publications/:id/settle",
    jsonBody((data) => ({ platform: expectString(data, "platform"), online: expectBoolean(data, "online") })),
    async (ctx) => {
      const payload: { platform: string; online: boolean } = ctx.req.valid("json");
      return ctx.json(await container.publishingService.settle(ctx.req.param("id"), payload.platform, payload.online));
    },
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
