import type { Hono } from "hono";
import type { Log } from "../../shared/domain/port/logger";
import type { WatermarkFeature } from "../../../app/runtime";
import { LocalWatermarkRunner } from "./runner-node";
import { watermarkRoutes } from "../routes";
import { WatermarkService } from "../domain/service";
import type { AntigravityAccountStatus, WatermarkRunner } from "../domain/types";

/** Wraps a WatermarkRunner as a self-contained feature plugin for the server. */
export function createWatermarkFeature(
  runner: WatermarkRunner | null,
  apiKey: string,
  customRunner?: WatermarkRunner,
): WatermarkFeature {
  const watermarkService: WatermarkService | null = runner && new WatermarkService(runner);
  const customWatermarkService: WatermarkService | undefined =
    customRunner && new WatermarkService(customRunner, "custom");
  return {
    generalAvailable: Boolean(watermarkService),
    customAvailable: Boolean(customWatermarkService),
    mount: (app: Hono) => {
      if (watermarkService) watermarkRoutes(app, watermarkService);
      if (customWatermarkService) watermarkRoutes(app, customWatermarkService, "custom");
    },
    check: async () => {
      if (!watermarkService) return { ok: false, message: "General watermark removal is disabled." };
      const status: AntigravityAccountStatus = await watermarkService.accountStatus(true);
      if (status.authMode === "api-key") {
        if (!apiKey) return { ok: false, message: "ANTIGRAVITY_API_KEY is not set in .env" };
        const response: Response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
          headers: { "x-goog-api-key": apiKey },
        });
        if (!response.ok) {
          const body: { error?: { message?: string } } = (await response.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          return { ok: false, message: body.error?.message ?? `API key rejected (HTTP ${response.status})` };
        }
      }
      if (!status.supported)
        return {
          ok: false,
          message: status.blocked || status.error || "Antigravity CLI is unavailable on this runtime",
        };
      if (status.available)
        return {
          ok: true,
          message: `Antigravity ready (${status.models.length} models · ${status.authMode === "oauth" ? "OAuth" : "API key"})`,
        };
      return { ok: false, message: status.blocked || status.error || "Antigravity is not authenticated" };
    },
  };
}

/** The local runner always provides Custom, with General controlled by configuration. */
export function createLocalWatermarkFeature(
  dataDir: string,
  apiKey: string,
  generalEnabled: boolean,
  log: Log,
): WatermarkFeature {
  return createWatermarkFeature(
    generalEnabled ? new LocalWatermarkRunner(dataDir, apiKey, undefined, "general", log) : null,
    apiKey,
    new LocalWatermarkRunner(dataDir, "", undefined, "custom", log),
  );
}
