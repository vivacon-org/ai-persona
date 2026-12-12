import type { Hono } from "hono";
import type { WatermarkFeature } from "../server/runtime";
import { LocalWatermarkRunner } from "./runner-node";
import { watermarkRoutes } from "./routes";
import { WatermarkService } from "./service";
import type { WatermarkRunner } from "./types";

/** Wraps a WatermarkRunner as a self-contained feature plugin for the server. */
export function createWatermarkFeature(runner: WatermarkRunner, apiKey: string, customRunner?: WatermarkRunner): WatermarkFeature {
  const watermarkService = new WatermarkService(runner);
  const customWatermarkService = customRunner && new WatermarkService(customRunner, "custom");
  return {
    mount: (app: Hono) => {
      watermarkRoutes(app, watermarkService);
      if (customWatermarkService) watermarkRoutes(app, customWatermarkService, "custom");
    },
    check: async () => {
      const st = await watermarkService.accountStatus(true);
      if (st.authMode === "api-key") {
        if (!apiKey) return { ok: false, message: "ANTIGRAVITY_API_KEY is not set in .env" };
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
          headers: { "x-goog-api-key": apiKey },
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          return { ok: false, message: body.error?.message ?? `API key rejected (HTTP ${res.status})` };
        }
      }
      if (!st.supported) return { ok: false, message: st.blocked || st.error || "Antigravity CLI is unavailable on this runtime" };
      if (st.available) return { ok: true, message: `Antigravity ready (${st.models.length} models · ${st.authMode === "oauth" ? "OAuth" : "API key"})` };
      return { ok: false, message: st.blocked || st.error || "Antigravity is not authenticated" };
    },
  };
}

/** Local Node watermark feature (loaded only when FEATURE_WATERMARK_REMOVAL is enabled). */
export function createLocalWatermarkFeature(dataDir: string, apiKey: string): WatermarkFeature {
  return createWatermarkFeature(
    new LocalWatermarkRunner(dataDir, apiKey),
    apiKey,
    new LocalWatermarkRunner(dataDir, "", undefined, "custom"),
  );
}
