import { readFileSync } from "node:fs";
import { join } from "node:path";
import { configFrom, parseEnv, type Config } from "./config";

/**
 * The project folder (holds .env, web-data/, logs/ and web/). AI_PERSONA_ROOT wins; otherwise it is found from this file's
 * own place (web/src/infra → three levels up), so the app works wherever the folder is cloned, on Mac, Windows or Linux.
 */
export function projectRoot(env: Record<string, string | undefined> = process.env): string {
  return env.AI_PERSONA_ROOT || join(import.meta.dirname, "..", "..", "..");
}

/** <project>/.env, with the process environment winning. Secrets stay in memory only. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const root = projectRoot(env);
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  } catch {
    // no .env yet
  }
  // Watermark removal is ON by default locally unless FEATURE_WATERMARK_REMOVAL=false.
  return configFrom(
    { FEATURE_WATERMARK_REMOVAL: "true", ...file, ...Object.fromEntries(Object.entries(env).filter(([, x]) => x)) } as Record<string, string>,
    root,
  );
}
