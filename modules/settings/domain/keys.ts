import type { Config } from "../../../shared/infra/config";

export interface KeyTestDeps {
  config: Config;
  gemini: { check(): Promise<string> };
  meta: { get(path: string, params: Record<string, string>): Promise<{ username?: string; name?: string }> };
  watermark?: { generalAvailable: boolean; check(): Promise<{ ok: boolean; message: string }> } | null;
}

export const PERSONA_MAX = 4000;

export const KEY_DEFS = [
  { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true, group: "meta" },
  { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false, group: "meta" },
  { name: "META_PAGE_ID", label: "Facebook page ID", secret: false, group: "meta" },
  { name: "GEMINI_API_KEY", label: "Gemini API key", secret: true, group: "gemini" },
  { name: "ANTIGRAVITY_API_KEY", label: "Antigravity API key", secret: true, group: "antigravity" },
] as const;

export type KeyGroup = "meta" | "gemini" | "antigravity";

export interface KeyInfo {
  name: string;
  label: string;
  secret: boolean;
  group: KeyGroup;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
}

/** API keys are injected at runtime (.env on the Mac, wrangler secrets on Cloudflare). The browser only gets hints. */
export function keyList(config: Config): KeyInfo[] {
  const values: Record<string, string> = {
    META_ACCESS_TOKEN: config.meta.token,
    META_IG_USER_ID: config.meta.igUserId,
    META_PAGE_ID: config.meta.pageId,
    GEMINI_API_KEY: config.gemini.apiKey,
    ANTIGRAVITY_API_KEY: config.antigravity.apiKey,
  };
  return KEY_DEFS.filter((d) => d.group !== "antigravity" || config.features.watermarkGeneralTab).map((d) => {
    const v = values[d.name] ?? "";
    return { name: d.name, label: d.label, secret: d.secret, group: d.group, set: !!v, hint: !v ? "" : d.secret ? (v.length > 12 ? "…" + v.slice(-4) : "set") : v };
  });
}

/** A free call that shows whether a key works. Never throws: the message is shown in Settings. */
export async function testKeys(c: KeyTestDeps, group: KeyGroup): Promise<{ ok: boolean; message: string }> {
  try {
    if (group === "gemini") return { ok: true, message: await c.gemini.check() };
    if (group === "antigravity") {
      if (!c.watermark?.generalAvailable) return { ok: false, message: "General watermark removal is disabled." };
      return await c.watermark.check();
    }
    const m = c.config.meta;
    if (!m.token) return { ok: false, message: "No token set" };
    if (m.igUserId) {
      const me = await c.meta.get(m.igUserId, { fields: "username" });
      return { ok: true, message: `Token works: Instagram @${me.username}` };
    }
    const me = await c.meta.get("me", { fields: "name" });
    return { ok: true, message: `Token works (${me.name}), but the Instagram user ID is empty` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
