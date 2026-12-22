import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "@/modules/shared/infra/config/config";
import { projectRoot } from "@/modules/shared/infra/config/config-node";
import { wrangler } from "./wrangler";

// npm run cf:secrets: gives the secrets in <project>/.env to the Worker (wrangler secret put).
// Values go through a pipe, never on the screen or into a file. Run it again after changing a key.
const NAMES: string[] = [
  "APP_SECRET",
  "GEMINI_API_KEY",
  "META_ACCESS_TOKEN",
  "ANTIGRAVITY_API_KEY",
  "YOUTUBE_ACCESS_TOKEN",
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "TIKTOK_ACCESS_TOKEN",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_REDIRECT_URI",
  "TIKTOK_REFRESH_TOKEN",
];

const env: Record<string, string> = parseEnv(readFileSync(join(projectRoot(), ".env"), "utf8"));
for (const name of NAMES) {
  if (!env[name]) {
    console.log(`${name}: empty in .env, skipped`);
    continue;
  }
  wrangler(["secret", "put", name], env[name]);
  console.log(`${name}: set`);
}
