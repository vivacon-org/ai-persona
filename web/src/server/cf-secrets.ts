import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "../infra/config";
import { wrangler } from "./wrangler";

// npm run cf:secrets: gives the secrets in ~/ai-persona/.env to the Worker (wrangler secret put).
// Values go through a pipe, never on the screen or into a file. Run it again after changing a key.
const NAMES = ["APP_SECRET", "GEMINI_API_KEY", "META_ACCESS_TOKEN"];

const root = process.env.AI_PERSONA_ROOT ?? join(homedir(), "ai-persona");
const env = parseEnv(readFileSync(join(root, ".env"), "utf8"));
for (const name of NAMES) {
  if (!env[name]) {
    console.log(`${name}: empty in .env, skipped`);
    continue;
  }
  wrangler(["secret", "put", name], env[name]);
  console.log(`${name}: set`);
}
