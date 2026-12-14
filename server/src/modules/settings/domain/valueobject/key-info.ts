export const PERSONA_MAX: 4000 = 4000;

export const KEY_DEFS: readonly [
  {
    readonly name: "META_ACCESS_TOKEN";
    readonly label: "Meta access token";
    readonly secret: true;
    readonly group: "meta";
  },
  {
    readonly name: "META_IG_USER_ID";
    readonly label: "Instagram user ID";
    readonly secret: false;
    readonly group: "meta";
  },
  { readonly name: "META_PAGE_ID"; readonly label: "Facebook page ID"; readonly secret: false; readonly group: "meta" },
  {
    readonly name: "GEMINI_API_KEY";
    readonly label: "Gemini API key";
    readonly secret: true;
    readonly group: "gemini";
  },
  {
    readonly name: "ANTIGRAVITY_API_KEY";
    readonly label: "Antigravity API key";
    readonly secret: true;
    readonly group: "antigravity";
  },
] = [
  { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true, group: "meta" },
  { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false, group: "meta" },
  { name: "META_PAGE_ID", label: "Facebook page ID", secret: false, group: "meta" },
  { name: "GEMINI_API_KEY", label: "Gemini API key", secret: true, group: "gemini" },
  { name: "ANTIGRAVITY_API_KEY", label: "Antigravity API key", secret: true, group: "antigravity" },
] as const;

export type KeyGroup = "meta" | "gemini" | "antigravity";

export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  group: KeyGroup;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
};
