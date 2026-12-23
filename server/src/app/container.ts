import type { Log } from "@/modules/shared/domain/port/logger";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { loadConfig } from "@/modules/shared/infra/config/config-node";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { ConsoleSink } from "@/modules/shared/infra/logging/console-sink";
import { FileSink } from "@/modules/shared/infra/logging/file-sink";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import { LEGACY_PERSONA_ID } from "@/modules/accounts";
import type { Container } from "./build";
import { buildPlatform, type Platform } from "./platform";
import { LocalCharacterRefStore } from "./local-character-ref-store";
import { MemoryRequestLimiter } from "./memory-request-limiter";
import { nodeClientIp } from "./node-client-ip";
import { REQUEST_LIMIT, USER_REQUEST_LIMIT } from "./request-limit";
import type { Runtime, WatermarkFeature } from "./runtime";

export type { Container, Platform };

type LocalWatermarkModule = {
  createLocalWatermarkFeature: (
    dataDir: string,
    generalEnabled: boolean,
    database: Database,
    personaId: string,
  ) => (log: Log, geminiApiKey: string) => WatermarkFeature;
};

/** Loads the local watermark plugin (source module in dev, bundled watermark-local.js on Solare) without pulling it into the Worker. */
async function loadLocalWatermark(
  config: Config,
  database: Database,
): Promise<((log: Log, geminiApiKey: string) => WatermarkFeature) | null> {
  try {
    const bundledPath: string = join(import.meta.dirname, "watermark-local.js");
    const moduleSpecifier: string = existsSync(bundledPath)
      ? pathToFileURL(bundledPath).href
      : "../modules/watermark/infra/local";
    const watermarkModule: LocalWatermarkModule = (await import(
      /* @vite-ignore */ moduleSpecifier
    )) as LocalWatermarkModule;
    return watermarkModule.createLocalWatermarkFeature(
      config.dataDir,
      config.features.watermarkGeneralTab,
      database,
      LEGACY_PERSONA_ID,
    );
  } catch {
    return null;
  }
}

/** The local runtime: SQLite file, media folder, logs to the console and ~/ai-persona/logs/app-<day>.log. */
export async function localRuntime(config: Config, dbPath?: string): Promise<Runtime> {
  mkdirSync(config.dataDir, { recursive: true });
  const database: Database = await openNodeSql(dbPath ?? join(config.dataDir, "app.sqlite"));
  return {
    name: "local",
    database,
    media: new LocalMediaStore(join(config.dataDir, "media"), config.publicMediaBaseUrl),
    logSinks: [new ConsoleSink(false), new FileSink(join(config.root, "server", "logs"))],
    passwordRounds: PASSWORD_ROUNDS.local,
    clientIp: nodeClientIp(config.clientIpHeader),
    requestLimiter: new MemoryRequestLimiter(REQUEST_LIMIT.requests, REQUEST_LIMIT.periodSeconds * 1000),
    userRequestLimiter: new MemoryRequestLimiter(USER_REQUEST_LIMIT.requests, USER_REQUEST_LIMIT.periodSeconds * 1000),
    mediaMaxAgeDays: null, // the disk is big: keep images
    watermark: await loadLocalWatermark(config, database),
    characterRefStore: config.imageGen?.refDir ? new LocalCharacterRefStore(config.imageGen.refDir) : null,
  };
}

/** The local platform (accounts and every persona). Server secrets come from ~/ai-persona/.env; users' keys and the rest are in the database. */
export async function makePlatform(config: Config = loadConfig(), dbPath?: string): Promise<Platform> {
  return buildPlatform(config, await localRuntime(config, dbPath));
}

/** One persona's container on the local platform (the owner by default), for command-line tools. */
export async function makeContainer(
  config: Config = loadConfig(),
  dbPath?: string,
  personaId: string = LEGACY_PERSONA_ID,
): Promise<Container> {
  return (await makePlatform(config, dbPath)).personaContainer(personaId);
}
