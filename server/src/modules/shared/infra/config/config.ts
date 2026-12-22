export function parseEnv(text: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line: string = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const equalsIndex: number = line.indexOf("=");
    if (equalsIndex < 0) continue;
    const key: string = line
      .slice(0, equalsIndex)
      .trim()
      .replace(/^export\s+/, "");
    let value: string = line.slice(equalsIndex + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0])
      value = value.slice(1, -1);
    entries[key] = value;
  }
  return entries;
}

import type { Config } from "@/modules/shared/domain/valueobject/config";
export type { Config };

/** Defaults for the settings edited in the app (Settings → App settings). Saved values in the database win. */
const DEFAULT_MODELS: string[] = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
const DEFAULT_LIMITS: Config["gemini"]["limits"] = {
  "gemini-3.5-flash-lite": { rpm: 10, rpd: 500 },
  "gemini-3.5-flash": { rpm: 5, rpd: 100 },
};

function parseBoolFlag(raw: string, fallback: boolean): boolean {
  const normalized: string = raw.trim().toLowerCase();
  if (!normalized) return fallback;
  if (normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no" || normalized === "off") return false;
  return fallback;
}

/**
 * Config from the environment: .env on the Mac, Worker vars and secrets on Cloudflare.
 * Only secrets and deploy values come from there. Tuning (models, limits, fetch timing) lives in the database.
 */
export function configFrom(values: Record<string, string | undefined>, root = ""): Config {
  const readValue: (key: string) => string = (key: string) => String(values[key] ?? "").trim();
  return {
    root,
    dataDir: root ? root + "/web-data" : "",
    port: readValue("WEB_PORT") ? Number(readValue("WEB_PORT")) : 8787,
    localJobs: readValue("LOCAL_JOBS").toLowerCase() !== "off",
    meta: {
      token: readValue("META_ACCESS_TOKEN"),
      igUserId: readValue("META_IG_USER_ID"),
      pageId: readValue("META_PAGE_ID"),
      version: readValue("META_GRAPH_VERSION") || "v26.0",
    },
    youtube: {
      token: readValue("YOUTUBE_ACCESS_TOKEN"),
      clientId: readValue("YOUTUBE_CLIENT_ID"),
      clientSecret: readValue("YOUTUBE_CLIENT_SECRET"),
      refreshToken: readValue("YOUTUBE_REFRESH_TOKEN"),
    },
    socialOAuth: {
      tiktok: {
        accessToken: readValue("TIKTOK_ACCESS_TOKEN"),
        clientId: readValue("TIKTOK_CLIENT_KEY"),
        clientSecret: readValue("TIKTOK_CLIENT_SECRET"),
        redirectUri: readValue("TIKTOK_REDIRECT_URI"),
        refreshToken: readValue("TIKTOK_REFRESH_TOKEN"),
      },
    },
    // Order tried. flash-lite first: measured about 2 s per call, flash took 11-20 s on the free tier.
    gemini: {
      apiKey: readValue("GEMINI_API_KEY"),
      ...(readValue("GEMINI_BASE_URL") ? { baseUrl: readValue("GEMINI_BASE_URL") } : {}),
      ...(readValue("CF_AIG_TOKEN") ? { gatewayToken: readValue("CF_AIG_TOKEN") } : {}),
      textModels: [...DEFAULT_MODELS],
      limits: structuredClone(DEFAULT_LIMITS),
    },
    antigravity: { apiKey: readValue("ANTIGRAVITY_API_KEY") },
    imageGen: {
      accountId: readValue("CLOUDFLARE_ACCOUNT_ID"),
      apiToken: readValue("CLOUDFLARE_API_TOKEN"),
      refDir: readValue("PERSONA_REF_DIR"),
    },
    features: { watermarkGeneralTab: parseBoolFlag(readValue("FEATURE_WATERMARK_GENERAL_TAB"), false) },
    trends: { accountPage: 12, hashtagPage: 8, accountEveryHours: 1, hashtagEveryHours: 3, accountPriority: 2 },
    publicMediaBaseUrl: readValue("PUBLIC_MEDIA_BASE_URL") || null,
    buildCommit: readValue("BUILD_COMMIT") || null,
    appSecret: readValue("APP_SECRET"),
  };
}
