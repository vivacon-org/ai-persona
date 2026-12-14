import { readFileSync } from "node:fs";
import { join } from "node:path";
import { configFrom, parseEnv } from "./config";
import type { Config } from "../../domain/valueobject/config";

/**
 * The project folder (holds .env, web-data/, logs/ and web/). AI_PERSONA_ROOT wins; otherwise it is found from this file's
 * own place (web/src/infra → three levels up), so the app works wherever the folder is cloned, on Mac, Windows or Linux.
 */
export function projectRoot(env: Record<string, string | undefined> = process.env): string {
  return env.AI_PERSONA_ROOT || join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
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
