import type { Log } from "@/modules/shared/domain/port/logger";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { loadConfig } from "@/modules/shared/infra/config/config-node";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { ConsoleSink } from "@/modules/shared/infra/logging/console-sink";
import { FileSink } from "@/modules/shared/infra/logging/file-sink";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import { LEGACY_TENANT_ID } from "@/modules/accounts";
import type { Container } from "./build";
import { buildPlatform, type Platform } from "./platform";
import { LocalPersonaRefStore } from "./local-persona-ref-store";
import type { Runtime, WatermarkFeature } from "./runtime";

export type { Container, Platform };

/** Loads the local watermark plugin (source module in dev, bundled watermark-local.js on Solare) without pulling it into the Worker. */
async function loadLocalWatermark(
  config: Config,
): Promise<((log: Log, geminiApiKey: string) => WatermarkFeature) | null> {
  try {
    const bundledPath: string = join(import.meta.dirname, "watermark-local.js");
    const moduleSpecifier: string = existsSync(bundledPath)
      ? pathToFileURL(bundledPath).href
      : "../modules/watermark/infra/local";
    const watermarkModule: {
      createLocalWatermarkFeature: (
        dataDir: string,
        apiKey: string,
        generalEnabled: boolean,
        log: Log,
      ) => WatermarkFeature;
    } = (await import(/* @vite-ignore */ moduleSpecifier)) as {
      createLocalWatermarkFeature: (
        dataDir: string,
        apiKey: string,
        generalEnabled: boolean,
        log: Log,
      ) => WatermarkFeature;
    };
    return (log, geminiApiKey) =>
      watermarkModule.createLocalWatermarkFeature(
        config.dataDir,
        geminiApiKey,
        config.features.watermarkGeneralTab,
        log,
      );
  } catch {
    return null;
  }
}

/** The local runtime: SQLite file, media folder, logs to the console and ~/ai-persona/logs/app-<day>.log. */
export async function localRuntime(config: Config, dbPath?: string): Promise<Runtime> {
  mkdirSync(config.dataDir, { recursive: true });
  return {
    name: "local",
    database: await openNodeSql(dbPath ?? join(config.dataDir, "app.sqlite")),
    media: new LocalMediaStore(join(config.dataDir, "media"), config.publicMediaBaseUrl),
    logSinks: [new ConsoleSink(false), new FileSink(join(config.root, "server", "logs"))],
    passwordRounds: PASSWORD_ROUNDS.local,
    mediaMaxAgeDays: null, // the disk is big: keep images
    watermark: await loadLocalWatermark(config),
    // Each tenant uses its own Cloudflare keys (Settings → Connections).
    imageGenerator: null,
    personaRefStore: config.imageGen?.refDir ? new LocalPersonaRefStore(config.imageGen.refDir) : null,
  };
}

/** The local platform (accounts and every tenant). Server secrets come from ~/ai-persona/.env; users' keys and the rest are in the database. */
export async function makePlatform(config: Config = loadConfig(), dbPath?: string): Promise<Platform> {
  return buildPlatform(config, await localRuntime(config, dbPath));
}

/** One tenant's container on the local platform (the owner by default), for command-line tools. */
export async function makeContainer(
  config: Config = loadConfig(),
  dbPath?: string,
  tenantId: string = LEGACY_TENANT_ID,
): Promise<Container> {
  return (await makePlatform(config, dbPath)).tenantContainer(tenantId);
}
