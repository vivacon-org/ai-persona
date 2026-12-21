import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { configFrom, parseEnv } from "./config";
import type { Config } from "@/modules/shared/domain/valueobject/config";

/**
 * The project folder (holds optional .env, web-data/, logs/ and client/). AI_PERSONA_ROOT wins; otherwise it is found
 * from this file's own place (bundled alongside migrations/, or server/src/... → six levels up).
 */
export function projectRoot(env: Record<string, string | undefined> = process.env): string {
  if (env.AI_PERSONA_ROOT) return env.AI_PERSONA_ROOT;
  if (existsSync(join(import.meta.dirname, "migrations"))) return import.meta.dirname;
  return join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
}

/**
 * <project>/.env merged with the process environment (a non-empty process value wins). The only place the Node side
 * reads .env: read it once at startup and hand the result to loadConfig and to the Node-only settings (WEB_HOST,
 * INIT_ACCOUNT_*, TLS_*, DUCKDNS_*). Secrets stay in memory only.
 */
export function readEnvValues(env: Record<string, string | undefined> = process.env): Record<string, string> {
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(projectRoot(env), ".env"), "utf8"));
  } catch {
    // no .env yet (expected when secrets are injected via runtime environment variables)
  }
  const values: Record<string, string> = { ...file };
  for (const [name, value] of Object.entries(env)) {
    if (value) values[name] = value;
  }
  return values;
}

/** Config from <project>/.env, with the process environment winning. Pass `values` from readEnvValues to skip a second read. */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  values: Record<string, string> = readEnvValues(env),
): Config {
  const configValues: Record<string, string> = { ...values };
  configValues.FEATURE_WATERMARK_GENERAL_TAB =
    values.FEATURE_WATERMARK_GENERAL_TAB?.trim() || values.FEATURE_WATERMARK_REMOVAL?.trim() || "true";
  return configFrom(configValues, projectRoot(env));
}
