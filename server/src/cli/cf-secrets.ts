import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "@/modules/shared/infra/config/config";
import { isProviderEnv } from "@/modules/shared/infra/config/provider-env";
import { projectRoot } from "@/modules/shared/infra/config/config-node";
import { wrangler } from "./wrangler";

// npm run cf:secrets: gives the secrets in <project>/.env to the Worker (wrangler secret put).
// Values go through a pipe, never on the screen or into a file. Run it again after changing a key.
// Only the operator's own secrets: users enter their third-party keys (Meta, YouTube, Gemini, Cloudflare) in Settings.
const NAMES: string[] = [
  "APP_SECRET",
  "RESEND_API_KEY",
  "CF_AIG_TOKEN",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_REDIRECT_URI",
  "YOUTUBE_OAUTH_CLIENT_ID",
  "YOUTUBE_OAUTH_CLIENT_SECRET",
  "YOUTUBE_REDIRECT_URI",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_REDIRECT_URI",
  "META_LOGIN_CONFIG_ID",
  "META_WEBHOOK_VERIFY_TOKEN",
];

const env: Record<string, string> = parseEnv(readFileSync(join(projectRoot(), ".env"), "utf8"));
// Plus the apps and webhooks of any other provider (OAUTH_<ID>_..., WEBHOOK_<ID>_VERIFY_TOKEN).
for (const name of [...NAMES, ...Object.keys(env).filter(isProviderEnv)]) {
  if (!env[name]) {
    console.log(`${name}: empty in .env, skipped`);
    continue;
  }
  wrangler(["secret", "put", name], env[name]);
  console.log(`${name}: set`);
}
