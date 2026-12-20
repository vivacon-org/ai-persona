import type { Hono } from "hono";
import type { WatermarkFeature } from "@/app/watermark-feature";
import type { PostsService } from "@/modules/publishing";
import { DAY } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { pacificDayStart } from "@/modules/shared/infra/client/rate-limiter";
import type { CandidatesService } from "@/modules/studio";
import { computeCounts } from "@/app/pipeline-counts";
import type { SourcesService, TrendStatsService } from "@/modules/trends";
import type { PersonaRepo } from "./domain/port/persona-repo";
import { keyList } from "./domain/service/keys";
import type { LogService } from "./domain/service/logs";
import type { SystemStatusService } from "./domain/service/system-status";
import type { TuningService } from "./domain/service/tuning";
import { type KeyGroup, PERSONA_MAX } from "./domain/valueobject/key-info";
import { body } from "@/modules/shared/infra/config/http";

export type SettingsRoutesDeps = {
  config: Config;
  personaRepo: PersonaRepo;
  tuningService: TuningService;
  systemStatusService: SystemStatusService;
  watermark: WatermarkFeature | null;
  sourcesService: SourcesService;
  candidatesService: CandidatesService;
  postsService: PostsService;
  logService: LogService;
  trendStatsService: TrendStatsService;
};

/** Settings screen: status, API key hints and tests, persona, app settings, hashtag budget, follower growth. */
export function settingsRoutes(app: Hono, container: SettingsRoutesDeps) {
  app.get("/api/keys", (ctx) => ctx.json(keyList(container.config)));
  app.post("/api/keys/test/:group", async (ctx) => {
    const rawGroup: string = ctx.req.param("group");
    const group: KeyGroup =
      rawGroup === "gemini" || rawGroup === "youtube" || rawGroup === "antigravity" ? rawGroup : "meta";
    return ctx.json(await container.systemStatusService.testKeys(group, container.watermark));
  });

  // Persona: her profile text, used in every Gemini call.
  app.get("/api/persona", async (ctx) =>
    ctx.json({ text: await container.personaRepo.profile(), name: await container.personaRepo.characterName() }),
  );
  app.put("/api/persona", async (ctx) => {
    const payload: { text?: string } = await body<{ text?: string }>(ctx);
    if (typeof payload.text !== "string") return ctx.json({ error: "text is required" }, 400);
    if (payload.text.length > PERSONA_MAX) return ctx.json({ error: `Too long: max ${PERSONA_MAX} characters` }, 400);
    await container.personaRepo.save(payload.text);
    return ctx.json({ text: await container.personaRepo.profile(), name: await container.personaRepo.characterName() });
  });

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
  app.put("/api/settings/:key", async (ctx) => {
    const payload: { value?: string } = await body<{ value?: string }>(ctx);
    const list: string[] = await container.systemStatusService.listAvailableModels();
    await container.tuningService.set(ctx.req.param("key"), String(payload.value ?? ""), list);
    return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
  });

  app.get("/api/setup", async (ctx) => {
    const [sources, hashtags, growth]: [
      Awaited<ReturnType<SourcesService["list"]>>,
      { name: string; lastUsedAt: number; freeAt: number }[],
      { sourceId: string; followers: number; before: number | null; beforeAt: number | null }[],
    ] = await Promise.all([
      container.sourcesService.list(),
      container.trendStatsService.hashtagWindow(Date.now() - 7 * DAY, 7 * DAY),
      container.trendStatsService.sourceGrowth(Date.now() - 8 * DAY),
    ]);
    return ctx.json({ sources, hashtags, growth });
  });

  // Setup / status
  app.get("/api/status", async (ctx) => {
    const models: string[] = container.config.gemini.textModels;
    const [usageByModel, hashtagsThisWeek, counts]: [
      Record<string, number>,
      number,
      {
        needPrompt: number;
        needImages: number;
        toReview: number;
        ready: number;
        drafts: number;
        failed: number;
        scheduled: number;
      },
    ] = await Promise.all([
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
