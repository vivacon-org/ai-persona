import type { Hono } from "hono";
import type { Container } from "../../app/build";
import { pacificDayStart } from "../shared/infra/client/rate-limiter";
import { keyList, testKeys } from "./domain/service/keys";
import { PERSONA_MAX } from "./domain/valueobject/key-info";
import { body } from "../shared/infra/config/http";
import { computeCounts } from "../studio";

/** Settings screen: status, API key hints and tests, persona, app settings, hashtag budget, follower growth. */
export function settingsRoutes(app: Hono, container: Container) {
  app.get("/api/keys", (ctx) => ctx.json(keyList(container.config)));
  app.post("/api/keys/test/:group", async (ctx) => {
    const rawGroup: string = ctx.req.param("group");
    const group: "meta" | "gemini" | "antigravity" =
      rawGroup === "gemini" ? "gemini" : rawGroup === "antigravity" ? "antigravity" : "meta";
    return ctx.json(await testKeys(container, group));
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

  // App log of the last 7 days (Settings → Logs). Problems only, unless ?level=all.
  app.get("/api/logs", async (ctx) => {
    const levels: string[] = ctx.req.query("level") === "all" ? ["info", "warn", "error"] : ["warn", "error"];
    return ctx.json(await container.logRepo.list(Date.now() - 7 * 86_400_000, levels));
  });

  // App settings (models, limits, fetch timing). Only valid values are accepted (tuning.ts).
  app.get("/api/settings", async (ctx) => {
    const list: string[] = await container.modelList.list();
    return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
  });
  app.put("/api/settings/:key", async (ctx) => {
    const payload: { value?: string } = await body<{ value?: string }>(ctx);
    const list: string[] = await container.modelList.list();
    await container.tuningService.set(ctx.req.param("key"), String(payload.value ?? ""), list);
    return ctx.json({ modelsReadable: list.length > 0, items: container.tuningService.list(list) });
  });

  app.get("/api/setup", async (ctx) => {
    const [sources, hashtags, growth]: [
      Awaited<ReturnType<Container["sourcesService"]["list"]>>,
      { name: string; lastUsedAt: number; freeAt: number }[],
      { sourceId: string; followers: number; before: number | null; beforeAt: number | null }[],
    ] = await Promise.all([
      container.sourcesService.list(),
      container.hashtagCache.window(Date.now() - 7 * 86_400_000, 7 * 86_400_000),
      container.sourceStatsRepo.growth(Date.now() - 8 * 86_400_000),
    ]);
    return ctx.json({ sources, hashtags, growth });
  });

  // Setup / status
  app.get("/api/status", async (ctx) => {
    const models: string[] = container.config.gemini.textModels;
    const [geminiUsage, hashtagsThisWeek, counts]: [
      { model: string; used: number; limit: { rpm: number; rpd: number } | null }[],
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
      Promise.all(
        models.map(async (model) => ({
          model,
          used: await container.quotaLimiter.usedToday(model),
          limit: container.config.gemini.limits[model] ?? null,
        })),
      ),
      container.hashtagCache.usedSince(Date.now() - 7 * 86_400_000),
      computeCounts(container),
    ]);
    return ctx.json({
      meta: container.metaClient.configured,
      metaUsage: container.metaClient.usage,
      metaPausedUntil: container.metaClient.pausedUntil,
      gemini: container.geminiApi.configured,
      geminiUsage,
      hashtagsThisWeek,
      autoPublish: !!container.config.publicMediaBaseUrl,
      accountEveryHours: container.config.trends.accountEveryHours,
      hashtagEveryHours: container.config.trends.hashtagEveryHours,
      accountPriority: container.config.trends.accountPriority,
      quotaResetsAt: pacificDayStart(Date.now()) + 86_400_000,
      features: {
        watermarkGeneralTab: container.watermark?.generalAvailable ?? false,
        watermarkCustomAvailable: container.watermark?.customAvailable ?? false,
      },
      counts,
    });
  });

  // Hashtag budget: which hashtags hold a slot and when each slot frees up
  app.get("/api/hashtags", async (ctx) =>
    ctx.json(await container.hashtagCache.window(Date.now() - 7 * 86_400_000, 7 * 86_400_000)),
  );
  app.get("/api/sources/growth", async (ctx) =>
    ctx.json(await container.sourceStatsRepo.growth(Date.now() - 7 * 86_400_000)),
  );
}
