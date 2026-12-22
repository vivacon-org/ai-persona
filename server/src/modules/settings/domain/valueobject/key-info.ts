export const PERSONA_MAX = 4000;
/** Her look for the image model: short on purpose, image models read short prompts best. */
export const PERSONA_LOOK_MAX = 2000;

export const KEY_DEFS: readonly Omit<KeyInfo, "set" | "hint">[] = [
  { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true, group: "meta" },
  { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false, group: "meta" },
  { name: "META_PAGE_ID", label: "Facebook page ID", secret: false, group: "meta" },
  { name: "YOUTUBE_ACCESS_TOKEN", label: "YouTube access token", secret: true, group: "youtube" },
  { name: "YOUTUBE_CLIENT_ID", label: "YouTube client ID", secret: true, group: "youtube" },
  { name: "YOUTUBE_CLIENT_SECRET", label: "YouTube client secret", secret: true, group: "youtube" },
  { name: "YOUTUBE_REFRESH_TOKEN", label: "YouTube refresh token", secret: true, group: "youtube" },
  { name: "TIKTOK_ACCESS_TOKEN", label: "TikTok access token", secret: true, group: "tiktok" },
  { name: "TIKTOK_CLIENT_KEY", label: "TikTok client key", secret: true, group: "tiktok" },
  { name: "TIKTOK_CLIENT_SECRET", label: "TikTok client secret", secret: true, group: "tiktok" },
  { name: "TIKTOK_REFRESH_TOKEN", label: "TikTok refresh token", secret: true, group: "tiktok" },
  { name: "GEMINI_API_KEY", label: "Gemini API key", secret: true, group: "gemini" },
  { name: "ANTIGRAVITY_API_KEY", label: "Antigravity API key", secret: true, group: "antigravity" },
] as const;

export type KeyGroup = "meta" | "youtube" | "tiktok" | "gemini" | "antigravity";

export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  group: KeyGroup;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
};
