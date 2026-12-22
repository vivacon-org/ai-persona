import type { Hono } from "hono";
import type { TenantKeyInfo } from "@/modules/accounts";
import type { WatermarkFeature } from "@/app/watermark-feature";
import type { InboxService } from "@/modules/inbox";
import type { PostsService } from "@/modules/publishing";
import { DAY } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { pacificDayStart } from "@/modules/shared/infra/client/rate-limiter";
import type { CandidatesService } from "@/modules/studio";
import { computeCounts } from "@/app/pipeline-counts";
import type { SourcesService, TrendStatsService } from "@/modules/trends";
import type { PersonaRepo } from "./domain/port/persona-repo";
import type { LogService } from "./domain/service/logs";
import type { SystemStatusService } from "./domain/service/system-status";
import type { TuningService } from "./domain/service/tuning";
import { PERSONA_LOOK_MAX, PERSONA_MAX } from "./domain/valueobject/key-info";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectString, expectStringOrUndefined } from "@/modules/shared/infra/http/request-validators";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";

export type SettingsRoutesDeps = {
  config: Config;
  /** This tenant's own API keys (encrypted at rest; the browser only sees hints). */
  tenantKeys: {
    list(): Promise<TenantKeyInfo[]>;
    set(name: string, value: string): Promise<void>;
    remove(name: string): Promise<void>;
  };
  /** The Test button of each integration (plugin). */
  integrations: { test(pluginId: string): Promise<{ ok: boolean; message: string }> };
  personaRepo: PersonaRepo;
  tuningService: TuningService;
  systemStatusService: SystemStatusService;
  watermark: WatermarkFeature | null;
  sourcesService: SourcesService;
  candidatesService: CandidatesService;
  postsService: PostsService;
  inboxService: InboxService;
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
    return ctx.json(await container.tenantKeys.list());
  });
  app.put(
    "/api/keys/:name",
    jsonBody((data) => ({ value: expectString(data, "value") })),
    async (ctx) => {
      await container.tenantKeys.set(ctx.req.param("name"), ctx.req.valid("json").value);
      return ctx.json(await container.tenantKeys.list());
    },
  );
  app.delete("/api/keys/:name", async (ctx) => {
    await container.tenantKeys.remove(ctx.req.param("name"));
    return ctx.json(await container.tenantKeys.list());
  });
  // Kept for older clients: the Integrations page calls POST /api/integrations/:id/test.
  app.post("/api/keys/test/:group", async (ctx) => ctx.json(await container.integrations.test(ctx.req.param("group"))));

  // Persona: her profile text, used in every Gemini call, and her look in a few lines, used by the image model.
  const personaView: () => Promise<{ text: string; look: string; name: string | null }> = async () => ({
    text: await container.personaRepo.profile(),
    look: await container.personaRepo.look(),
    name: await container.personaRepo.characterName(),
  });
  app.get("/api/persona", async (ctx) => ctx.json(await personaView()));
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
      if (payload.text !== undefined) await container.personaRepo.save(payload.text);
      if (payload.look !== undefined) await container.personaRepo.saveLook(payload.look);
      return ctx.json(await personaView());
    },
  );

  // App log of the last 7 days (Settings â†’ Logs). Problems only, unless ?level=all.
  app.get("/api/logs", async (ctx) => {
    const levels: string[] = ctx.req.query("level") === "all" ? ["info", "warn", "error"] : ["warn", "error"];
    return ctx.json(await container.logService.list(Date.now() - 7 * DAY, levels));
  });

  // App settings (models, limits, fetch timing). Only valid values are accepted (tuning.ts).
  app.get("/api/settings", async (ctx) => {
    const list: string[] = await container.systemStatusService.listAvailableModels();
    return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
  });
  app.put(
    "/api/settings/:key",
    jsonBody((data) => ({ value: expectString(data, "value") })),
    async (ctx) => {
      const list: string[] = await container.systemStatusService.listAvailableModels();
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
    const models: string[] = container.config.gemini.textModels;
    const [usageByModel, hashtagsThisWeek, counts] = await Promise.all([
      container.systemStatusService.usedTodayAll(),
      container.trendStatsService.hashtagsUsedSince(Date.now() - 7 * DAY),
      computeCounts(container),
    ]);
    const geminiUsage: { model: string; used: number; limit: { rpm: number; rpd: number } | null }[] = models.map(
      (model) => ({
        model,
        used: usageByModel[model] ?? 0,
        limit: container.config.gemini.limits[model] ?? null,
      }),
    );
    return ctx.json({
      ...container.systemStatusService.summary(),
      geminiUsage,
      hashtagsThisWeek,
      autoPublish: !!container.config.publicMediaBaseUrl,
      accountEveryHours: container.config.trends.accountEveryHours,
      hashtagEveryHours: container.config.trends.hashtagEveryHours,
      accountPriority: container.config.trends.accountPriority,
      quotaResetsAt: pacificDayStart(Date.now()) + DAY,
      features: {
        watermarkGeneralTab: container.watermark?.generalAvailable ?? false,
        watermarkCustomAvailable: container.watermark?.customAvailable ?? false,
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
