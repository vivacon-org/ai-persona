export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

export interface Config {
  root: string;
  dataDir: string;
  port: number;
  /** Local server only: run the background jobs (fetch, publish scheduled posts, insights, cleanup). LOCAL_JOBS=off when Cloudflare runs them. */
  localJobs: boolean;
  meta: { token: string; igUserId: string; pageId: string; version: string };
  gemini: { apiKey: string; baseUrl?: string; gatewayToken?: string; textModels: string[]; limits: Record<string, { rpm: number; rpd: number }> };
  antigravity: { apiKey: string };
  features: { watermarkGeneralTab: boolean };
  trends: {
    accountPage: number;
    hashtagPage: number;
    accountEveryHours: number; // accounts: cheap at Meta (about 1 s) and they matter most, so checked often
    hashtagEveryHours: number;
    accountPriority: number; // account posts rank this many times higher than hashtag posts
  };
  publicMediaBaseUrl: string | null;
  /** The git commit this copy was deployed from (BUILD_COMMIT, set by the CI deploy); null when run by hand. */
  buildCommit: string | null;
  /** Injected at runtime (.env / wrangler secret). Peppers the password hash and signs login cookies. */
  appSecret: string;
}

/** Defaults for the settings edited in the app (Settings → App settings). Saved values in the database win. */
export const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
export const DEFAULT_LIMITS: Config["gemini"]["limits"] = { "gemini-3.5-flash-lite": { rpm: 10, rpd: 500 }, "gemini-3.5-flash": { rpm: 5, rpd: 100 } };

function parseBoolFlag(raw: string, fallback: boolean): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return fallback;
  if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
  if (s === "false" || s === "0" || s === "no" || s === "off") return false;
  return fallback;
}

/**
 * Config from the environment: .env on the Mac, Worker vars and secrets on Cloudflare.
 * Only secrets and deploy values come from there. Tuning (models, limits, fetch timing) lives in the database.
 */
export function configFrom(values: Record<string, string | undefined>, root = ""): Config {
  const v = (k: string) => String(values[k] ?? "").trim();
  return {
    root,
    dataDir: root ? root + "/web-data" : "",
    port: v("WEB_PORT") ? Number(v("WEB_PORT")) : 8787,
    localJobs: v("LOCAL_JOBS").toLowerCase() !== "off",
    meta: { token: v("META_ACCESS_TOKEN"), igUserId: v("META_IG_USER_ID"), pageId: v("META_PAGE_ID"), version: v("META_GRAPH_VERSION") || "v21.0" },
    // Order tried. flash-lite first: measured about 2 s per call, flash took 11-20 s on the free tier.
    gemini: {
      apiKey: v("GEMINI_API_KEY"),
      baseUrl: v("GEMINI_BASE_URL") || undefined,
      gatewayToken: v("CF_AIG_TOKEN") || undefined,
      textModels: [...DEFAULT_MODELS],
      limits: structuredClone(DEFAULT_LIMITS),
    },
    antigravity: { apiKey: v("ANTIGRAVITY_API_KEY") },
    features: { watermarkGeneralTab: parseBoolFlag(v("FEATURE_WATERMARK_GENERAL_TAB"), false) },
    trends: { accountPage: 12, hashtagPage: 8, accountEveryHours: 1, hashtagEveryHours: 3, accountPriority: 2 },
    publicMediaBaseUrl: v("PUBLIC_MEDIA_BASE_URL") || null,
    buildCommit: v("BUILD_COMMIT") || null,
    appSecret: v("APP_SECRET"),
  };
}
