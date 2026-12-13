import type { Hono } from "hono";
import type { Container } from "../../server/build";
import { pacificDayStart } from "../shared/infra/client/rate-limiter";
import { keyList, testKeys } from "./domain/service/keys";
import { PERSONA_MAX } from "./domain/valueobject/key-info";
import { body } from "../shared/infra/config/http";
import { computeCounts } from "../studio";

/** Settings screen: status, API key hints and tests, persona, app settings, hashtag budget, follower growth. */
export function settingsRoutes(app: Hono, c: Container) {
  app.get("/api/keys", (ctx) => ctx.json(keyList(c.config)));
  app.post("/api/keys/test/:group", async (ctx) => {
    const g = ctx.req.param("group");
    const group = g === "gemini" ? "gemini" : g === "antigravity" ? "antigravity" : "meta";
    return ctx.json(await testKeys(c, group));
  });

  // Persona: her profile text, used in every Gemini call.
  app.get("/api/persona", async (ctx) => ctx.json({ text: await c.persona.profile(), name: await c.persona.characterName() }));
  app.put("/api/persona", async (ctx) => {
    const b = await body<{ text?: string }>(ctx);
    if (typeof b.text !== "string") return ctx.json({ error: "text is required" }, 400);
    if (b.text.length > PERSONA_MAX) return ctx.json({ error: `Too long: max ${PERSONA_MAX} characters` }, 400);
    await c.persona.save(b.text);
    return ctx.json({ text: await c.persona.profile(), name: await c.persona.characterName() });
  });

  // App log of the last 7 days (Settings → Logs). Problems only, unless ?level=all.
  app.get("/api/logs", async (ctx) => {
    const levels = ctx.req.query("level") === "all" ? ["info", "warn", "error"] : ["warn", "error"];
    return ctx.json(await c.logRepo.list(Date.now() - 7 * 86_400_000, levels));
  });

  // App settings (models, limits, fetch timing). Only valid values are accepted (tuning.ts).
  app.get("/api/settings", async (ctx) => {
    const list = await c.models.list();
    return ctx.json({ modelsReadable: list.length > 0, items: c.tuning.list(list) });
  });
  app.put("/api/settings/:key", async (ctx) => {
    const b = await body<{ value?: string }>(ctx);
    const list = await c.models.list();
    await c.tuning.set(ctx.req.param("key"), String(b.value ?? ""), list);
    return ctx.json({ modelsReadable: list.length > 0, items: c.tuning.list(list) });
  });

  app.get("/api/setup", async (ctx) => {
    const [sources, hashtags, growth] = await Promise.all([
      c.sourcesService.list(),
      c.hashtags.window(Date.now() - 7 * 86_400_000, 7 * 86_400_000),
      c.sourceStatsRepo.growth(Date.now() - 8 * 86_400_000),
    ]);
    return ctx.json({ sources, hashtags, growth });
  });

  // Setup / status
  app.get("/api/status", async (ctx) => {
    const models = c.config.gemini.textModels;
    const [geminiUsage, hashtagsThisWeek, counts] = await Promise.all([
      Promise.all(models.map(async (m) => ({ model: m, used: await c.limiter.usedToday(m), limit: c.config.gemini.limits[m] ?? null }))),
      c.hashtags.usedSince(Date.now() - 7 * 86_400_000),
      computeCounts(c),
    ]);
    return ctx.json({
      meta: c.meta.configured,
      metaUsage: c.meta.usage,
      metaPausedUntil: c.meta.pausedUntil,
      gemini: c.gemini.configured,
      geminiUsage,
      hashtagsThisWeek,
      autoPublish: !!c.config.publicMediaBaseUrl,
      accountEveryHours: c.config.trends.accountEveryHours,
      hashtagEveryHours: c.config.trends.hashtagEveryHours,
      accountPriority: c.config.trends.accountPriority,
      quotaResetsAt: pacificDayStart(Date.now()) + 86_400_000,
      features: {
        watermarkGeneralTab: c.watermark?.generalAvailable ?? false,
        watermarkCustomAvailable: c.watermark?.customAvailable ?? false,
      },
      counts,
    });
  });

  // Hashtag budget: which hashtags hold a slot and when each slot frees up
  app.get("/api/hashtags", async (ctx) => ctx.json(await c.hashtags.window(Date.now() - 7 * 86_400_000, 7 * 86_400_000)));
  app.get("/api/sources/growth", async (ctx) => ctx.json(await c.sourceStatsRepo.growth(Date.now() - 7 * 86_400_000)));
}
