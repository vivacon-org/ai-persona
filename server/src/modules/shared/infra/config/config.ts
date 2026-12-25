import { oauthApps, webhookTokens } from "./provider-env";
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

const DEFAULT_STORAGE_LIMIT_MB = 250;

/** Anything but a positive number means the default: a typing mistake must not turn the limit off. */
function storageLimitMb(raw: string): number {
  const megabytes: number = Number(raw);
  return Number.isFinite(megabytes) && megabytes > 0 ? megabytes : DEFAULT_STORAGE_LIMIT_MB;
}

/**
 * Config from the environment: .env on the Mac, Worker vars and secrets on Cloudflare.
 * Only the operator's secrets and deploy values come from there. Third-party keys (Meta, YouTube, Gemini, Cloudflare)
 * are each persona's own, saved encrypted in the database (Settings → Connections) and filled in by personaConfig.
 * Tuning (models, limits, fetch timing) lives in the database.
 */
export function configFrom(values: Record<string, string | undefined>, root = ""): Config {
  const readValue: (key: string) => string = (key: string) => String(values[key] ?? "").trim();
  const appUrl: string = (readValue("APP_URL") || readValue("PUBLIC_BASE_URL")).replace(/\/$/, "");
  const names: string[] = Object.keys(values);
  return {
    root,
    dataDir: root ? root + "/web-data" : "",
    port: readValue("WEB_PORT") ? Number(readValue("WEB_PORT")) : 8787,
    localJobs: readValue("LOCAL_JOBS").toLowerCase() !== "off",
    meta: { version: readValue("META_GRAPH_VERSION") || "v26.0" },
    socialOAuth: oauthApps(names, readValue, appUrl),
    webhooks: webhookTokens(names, readValue),
    // Order tried. flash-lite first: measured about 2 s per call, flash took 11-20 s on the free tier.
    gemini: {
      apiKey: "",
      ...(readValue("GEMINI_BASE_URL") ? { baseUrl: readValue("GEMINI_BASE_URL") } : {}),
      ...(readValue("CF_AIG_TOKEN") ? { gatewayToken: readValue("CF_AIG_TOKEN") } : {}),
      textModels: [...DEFAULT_MODELS],
      limits: structuredClone(DEFAULT_LIMITS),
    },
    mediaBridgeUrl: readValue("MEDIA_BRIDGE_URL").replace(/\/+$/, "") || null,
    media: { quality: "standard" },
    imageGen: {
      refDir: readValue("PERSONA_REF_DIR"),
    },
    features: { watermarkGeneralTab: parseBoolFlag(readValue("FEATURE_WATERMARK_GENERAL_TAB"), false) },
    trends: { accountPage: 12, hashtagPage: 8, accountEveryHours: 1, hashtagEveryHours: 3, accountPriority: 2 },
    publicMediaBaseUrl: readValue("PUBLIC_MEDIA_BASE_URL") || null,
    buildCommit: readValue("BUILD_COMMIT") || null,
    appSecret: readValue("APP_SECRET"),
    appUrl: appUrl || null,
    clientIpHeader: readValue("CLIENT_IP_HEADER").toLowerCase() || null,
    mail: { resendApiKey: readValue("RESEND_API_KEY"), from: readValue("MAIL_FROM") },
    signupOpen: parseBoolFlag(readValue("ALLOW_SIGNUP"), true),
    storageLimitBytes: storageLimitMb(readValue("STORAGE_LIMIT_MB")) * 1024 * 1024,
  };
}
