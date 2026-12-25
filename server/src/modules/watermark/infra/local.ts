import type { Hono } from "hono";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { WatermarkFeature } from "@/app/runtime";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import { WatermarkHistoryRepoImpl } from "./persistence/watermark-history-repo-impl";
import { cleanKnownWatermark } from "./known-watermark";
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
    clean: (name, bytes) => cleanKnownWatermark(name, bytes),
    mount: (app: Hono, studio) => {
      if (watermarkService) watermarkRoutes(app, watermarkService, "general", studio);
      if (customWatermarkService) watermarkRoutes(app, customWatermarkService, "custom", studio);
    },
    prune: async (before) => {
      await watermarkService?.prune(before);
      await customWatermarkService?.prune(before);
    },
  };
}

/**
 * The local tool: Custom always, General controlled by configuration. The runners are made once and outlive the
 * persona's container (which is rebuilt when a key changes), so a running batch and its list are never doubled.
 */
export function createLocalWatermarkFeature(
  dataDir: string,
  generalEnabled: boolean,
  database: Database,
  personaId: string,
): (log: Log, apiKey: string) => WatermarkFeature {
  const historyRepo: WatermarkHistoryRepoImpl = new WatermarkHistoryRepoImpl(database, personaId);
  let runners: { general: LocalWatermarkRunner | null; custom: LocalWatermarkRunner } | null = null;
  return (log, apiKey) => {
    runners ??= {
      general: generalEnabled ? new LocalWatermarkRunner(dataDir, apiKey, "general", log, { historyRepo }) : null,
      custom: new LocalWatermarkRunner(dataDir, "", "custom", log, { historyRepo }),
    };
    runners.general?.connect(apiKey, log);
    runners.custom.connect("", log);
    return createWatermarkFeature(runners.general, runners.custom);
  };
}
