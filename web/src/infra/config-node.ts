import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { configFrom, parseEnv, type Config } from "./config";

/** ~/ai-persona/.env, with the process environment winning. Secrets stay in memory only. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const root = env.AI_PERSONA_ROOT ?? join(homedir(), "ai-persona");
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  } catch {
    // no .env yet
  }
  return configFrom({ ...file, ...Object.fromEntries(Object.entries(env).filter(([, x]) => x)) } as Record<string, string>, root);
}

