import type { Hono } from "hono";
import type { PersonaKeyInfo } from "@/modules/accounts";
import type { WatermarkFeature } from "@/app/watermark-feature";
import type { AutopilotReviewService } from "@/modules/autopilot";
import type { InboxService } from "@/modules/inbox";
import type { PostsService } from "@/modules/publishing";
import { DAY } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { pacificDayStart } from "@/modules/shared/infra/client/rate-limiter";
import type { CandidatesService } from "@/modules/studio";
import { computeCounts } from "@/app/pipeline-counts";
import type { SourcesService, TrendStatsService } from "@/modules/trends";
import type { CharacterRepo } from "./domain/port/character-repo";
import type { LogService } from "./domain/service/logs";
import type { ModelList } from "@/modules/shared/infra/client/model/model-list";
import type { Integrations } from "@/app/integrations";
import type { TuningService } from "./domain/service/tuning";
import { PERSONA_LOOK_MAX, PERSONA_MAX } from "./domain/valueobject/key-info";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectString, expectStringOrUndefined } from "@/modules/shared/infra/http/request-validators";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";

export type SettingsRoutesDeps = {
  config: Config;
  /** This persona's own API keys (encrypted at rest; the browser only sees hints). */
  personaKeys: {
    list(): Promise<PersonaKeyInfo[]>;
    update(values: Record<string, string | null>): Promise<void>;
  };
  /** The Test button, the connected services and what each part of the app can use. */
  integrations: Pick<Integrations, "test" | "services" | "features">;
  characterRepo: CharacterRepo;
  tuningService: TuningService;
  /** The models of the text AI in use. */
  modelList: ModelList;
  watermark: WatermarkFeature | null;
  /** Studio downloads the public short videos that a network does not share. */
  videoDownload: boolean;
  sourcesService: SourcesService;
  candidatesService: CandidatesService;
  postsService: PostsService;
  inboxService: InboxService;
  autopilotReviewService: AutopilotReviewService;
  logService: LogService;
  trendStatsService: TrendStatsService;
};

/** Settings screen: status, API key hints and tests, persona, app settings, hashtag budget, follower growth. */
export function settingsRoutes(app: Hono, container: SettingsRoutesDeps): void {
  app.use("/api/keys/*", async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });
  app.get("/api/keys", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    return ctx.json(await container.personaKeys.list());
  });
  app.put(
    "/api/keys/:name",
    jsonBody((data) => ({ value: expectString(data, "value") })),
    async (ctx) => {
      await container.personaKeys.update({ [ctx.req.param("name")]: ctx.req.valid("json").value });
      return ctx.json(await container.personaKeys.list());
    },
  );
  app.delete("/api/keys/:name", async (ctx) => {
    await container.personaKeys.update({ [ctx.req.param("name")]: null });
    return ctx.json(await container.personaKeys.list());
  });
  // Kept for older clients: the Integrations page calls POST /api/integrations/:id/test.
  app.post("/api/keys/test/:group", async (ctx) => ctx.json(await container.integrations.test(ctx.req.param("group"))));

  // Persona: her profile text, used in every text AI call, and her look in a few lines, used by the image model.
  const characterView: () => Promise<{ text: string; look: string; name: string | null }> = async () => ({
    text: await container.characterRepo.profile(),
    look: await container.characterRepo.look(),
    name: await container.characterRepo.characterName(),
  });
  app.get("/api/persona", async (ctx) => ctx.json(await characterView()));
  app.put(
    "/api/persona",
    jsonBody((data): { text?: string; look?: string } => {
      const text: string | undefined = expectStringOrUndefined(data, "text");
      const look: string | undefined = expectStringOrUndefined(data, "look");
      if (text === undefined && look === undefined) throw new DomainError("text is required");
      if (text !== undefined && text.length > PERSONA_MAX)
        throw new DomainError(`Too long: max ${PERSONA_MAX} characters`);
      if (look !== undefined && look.length > PERSONA_LOOK_MAX)
        throw new DomainError(`Too long: max ${PERSONA_LOOK_MAX} characters`);
      return { ...(text !== undefined ? { text } : {}), ...(look !== undefined ? { look } : {}) };
    }),
    async (ctx) => {
      const payload: { text?: string; look?: string } = ctx.req.valid("json");
      if (payload.text !== undefined) await container.characterRepo.save(payload.text);
      if (payload.look !== undefined) await container.characterRepo.saveLook(payload.look);
      return ctx.json(await characterView());
    },
  );

  // App log of the last 7 days (Settings â†’ Logs). Problems only, unless ?level=all.
  app.get("/api/logs", async (ctx) => {
    const levels: string[] = ctx.req.query("level") === "all" ? ["info", "warn", "error"] : ["warn", "error"];
    return ctx.json(await container.logService.list(Date.now() - 7 * DAY, levels));
  });

  // App settings (models, limits, fetch timing). Only valid values are accepted (tuning.ts).
  app.get("/api/settings", async (ctx) => {
    const list: string[] = await container.modelList.list();
    return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
  });
  app.put(
    "/api/settings/:key",
    jsonBody((data) => ({ value: expectString(data, "value") })),
    async (ctx) => {
      const list: string[] = await container.modelList.list();
      await container.tuningService.set(ctx.req.param("key"), ctx.req.valid("json").value, list);
      return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
    },
  );

  app.get("/api/setup", async (ctx) => {
    const [sources, hashtags, growth] = await Promise.all([
      container.sourcesService.list(),
      container.trendStatsService.hashtagWindow(Date.now() - 7 * DAY, 7 * DAY),
      container.trendStatsService.sourceGrowth(Date.now() - 8 * DAY),
    ]);
    return ctx.json({ sources, hashtags, growth });
  });

  // Setup / status
  app.get("/api/status", async (ctx) => {
    const [services, features, hashtagsThisWeek, counts] = await Promise.all([
      container.integrations.services(),
      container.integrations.features(),
      container.trendStatsService.hashtagsUsedSince(Date.now() - 7 * DAY),
      computeCounts(container),
    ]);
    return ctx.json({
      services,
      capabilities: features,
      hashtagsThisWeek,
      autoPublish: !!container.config.publicMediaBaseUrl,
      accountEveryHours: container.config.trends.accountEveryHours,
      hashtagEveryHours: container.config.trends.hashtagEveryHours,
      accountPriority: container.config.trends.accountPriority,
      quotaResetsAt: pacificDayStart(Date.now()) + DAY,
      features: {
        watermarkGeneralTab: container.watermark?.generalAvailable ?? false,
        watermarkCustomAvailable: container.watermark?.customAvailable ?? false,
        videoDownload: container.videoDownload,
      },
      counts,
    });
  });

  // Hashtag budget: which hashtags hold a slot and when each slot frees up
  app.get("/api/hashtags", async (ctx) =>
    ctx.json(await container.trendStatsService.hashtagWindow(Date.now() - 7 * DAY, 7 * DAY)),
  );
  app.get("/api/sources/growth", async (ctx) =>
    ctx.json(await container.trendStatsService.sourceGrowth(Date.now() - 7 * DAY)),
  );
}
