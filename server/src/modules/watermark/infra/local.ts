import type { Hono } from "hono";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { WatermarkFeature } from "@/app/runtime";
import { LocalWatermarkRunner } from "./runner-node";
import { watermarkRoutes } from "@/modules/watermark/routes";
import { WatermarkService } from "@/modules/watermark/domain/service";
import type { WatermarkRunner } from "@/modules/watermark/domain/types";

/** Wraps a WatermarkRunner as a self-contained feature plugin for the server. */
export function createWatermarkFeature(
  runner: WatermarkRunner | null,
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
    new LocalWatermarkRunner(dataDir, "", undefined, "custom", log),
  );
}
