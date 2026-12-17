import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { configFrom, parseEnv } from "./config";
import type { Config } from "../../domain/valueobject/config";

/**
 * The project folder (holds .env, web-data/, logs/ and web/). AI_PERSONA_ROOT wins; otherwise it is found from this file's
 * own place (bundled alongside migrations/, or web/src/infra → six levels up), so the app works wherever it runs.
 */
export function projectRoot(env: Record<string, string | undefined> = process.env): string {
  if (env.AI_PERSONA_ROOT) return env.AI_PERSONA_ROOT;
  if (existsSync(join(import.meta.dirname, "migrations"))) return import.meta.dirname;
  return join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
}

/** <project>/.env, with the process environment winning. Secrets stay in memory only. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const root: string = projectRoot(env);
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  } catch {
    // no .env yet
  }
  const values: { [x: string]: string } = { ...file };
  for (const [name, value] of Object.entries(env)) {
    if (value) values[name] = value;
  }
  values.FEATURE_WATERMARK_GENERAL_TAB =
    values.FEATURE_WATERMARK_GENERAL_TAB?.trim() || values.FEATURE_WATERMARK_REMOVAL?.trim() || "true";
  return configFrom(values, root);
}
