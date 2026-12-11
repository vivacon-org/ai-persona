import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../infra/config";
import { loadConfig } from "../infra/config-node";
import { LocalMediaStore } from "../infra/files";
import { ConsoleSink } from "../infra/log";
import { FileSink } from "../infra/log-node";
import { openNodeSql } from "../infra/node-db";
import { PASSWORD_ROUNDS } from "../infra/secrets";
import { buildContainer, type Container } from "./build";
import type { Runtime, WatermarkFeature } from "./runtime";

export type { Container };

/** Loads src/watermark/local dynamically only when FEATURE_WATERMARK_REMOVAL is enabled (so CI/Cloudflare can ignore src/watermark/). */
async function loadLocalWatermark(config: Config): Promise<WatermarkFeature | null> {
  if (!config.features.watermarkRemoval) return null;
  const modPath = "../watermark/local";
  const mod = (await import(/* @vite-ignore */ modPath)) as {
    createLocalWatermarkFeature: (dataDir: string, apiKey: string) => WatermarkFeature;
  };
  return mod.createLocalWatermarkFeature(config.dataDir, config.antigravity.apiKey);
}

/** The Mac runtime: SQLite file, media folder, logs to the console and ~/ai-persona/logs/app-<day>.log. */
export async function macRuntime(config: Config, dbPath?: string): Promise<Runtime> {
  mkdirSync(config.dataDir, { recursive: true });
  return {
    name: "mac",
    sql: await openNodeSql(dbPath ?? join(config.dataDir, "app.sqlite")),
    media: new LocalMediaStore(join(config.dataDir, "media"), config.publicMediaBaseUrl),
    logSinks: [new ConsoleSink(false), new FileSink(join(config.root, "logs"))],
    passwordRounds: PASSWORD_ROUNDS.mac,
    mediaMaxAgeDays: null, // the disk is big: keep images
    watermark: await loadLocalWatermark(config),
  };
}

/** Local (Mac) container. Secrets come from ~/ai-persona/.env; settings and persona are in the database. */
export async function makeContainer(config: Config = loadConfig(), dbPath?: string) {
  const c = buildContainer(config, await macRuntime(config, dbPath));
  await c.tuning.load();
  return c;
}
