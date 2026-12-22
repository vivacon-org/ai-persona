/** Third-party API keys each tenant brings. Stored encrypted (tenant_keys); the browser only ever sees a hint. */
export type TenantKeyName =
  | "META_ACCESS_TOKEN"
  | "META_IG_USER_ID"
  | "META_PAGE_ID"
  | "YOUTUBE_ACCESS_TOKEN"
  | "YOUTUBE_CLIENT_ID"
  | "YOUTUBE_CLIENT_SECRET"
  | "YOUTUBE_REFRESH_TOKEN"
  | "TIKTOK_ACCESS_TOKEN"
  | "GEMINI_API_KEY"
  | "CLOUDFLARE_ACCOUNT_ID"
  | "CLOUDFLARE_API_TOKEN";

export type TenantKeyGroup = "meta" | "youtube" | "tiktok" | "gemini" | "cloudflare";

export type TenantKeyDef = { name: TenantKeyName; label: string; secret: boolean; group: TenantKeyGroup };

export const TENANT_KEY_DEFS: readonly TenantKeyDef[] = [
  { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true, group: "meta" },
  { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false, group: "meta" },
  { name: "META_PAGE_ID", label: "Facebook page ID", secret: false, group: "meta" },
  { name: "YOUTUBE_ACCESS_TOKEN", label: "YouTube access token", secret: true, group: "youtube" },
  { name: "YOUTUBE_CLIENT_ID", label: "YouTube client ID", secret: true, group: "youtube" },
  { name: "YOUTUBE_CLIENT_SECRET", label: "YouTube client secret", secret: true, group: "youtube" },
  { name: "YOUTUBE_REFRESH_TOKEN", label: "YouTube refresh token", secret: true, group: "youtube" },
  { name: "TIKTOK_ACCESS_TOKEN", label: "TikTok access token", secret: true, group: "tiktok" },
  { name: "GEMINI_API_KEY", label: "Gemini API key", secret: true, group: "gemini" },
  { name: "CLOUDFLARE_ACCOUNT_ID", label: "Cloudflare account ID", secret: false, group: "cloudflare" },
  { name: "CLOUDFLARE_API_TOKEN", label: "Cloudflare API token (Workers AI)", secret: true, group: "cloudflare" },
];

/** Longest value accepted for one key. */
export const TENANT_KEY_MAX = 4096;

export function isTenantKeyName(name: string): name is TenantKeyName {
  return TENANT_KEY_DEFS.some((def) => def.name === name);
}
