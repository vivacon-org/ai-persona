import type { Config } from "../infra/config";
import type { Container } from "./build";

export const KEY_DEFS = [
  { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true, group: "meta" },
  { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false, group: "meta" },
  { name: "META_PAGE_ID", label: "Facebook page ID", secret: false, group: "meta" },
  { name: "GEMINI_API_KEY", label: "Gemini API key", secret: true, group: "gemini" },
] as const;

export interface KeyInfo {
  name: string;
  label: string;
  secret: boolean;
  group: "meta" | "gemini";
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
}

/** API keys are injected at runtime (.env on the Mac, wrangler secrets on Cloudflare). The browser only gets hints. */
export function keyList(config: Config): KeyInfo[] {
  const values: Record<string, string> = {
    META_ACCESS_TOKEN: config.meta.token, META_IG_USER_ID: config.meta.igUserId, META_PAGE_ID: config.meta.pageId, GEMINI_API_KEY: config.gemini.apiKey,
  };
  return KEY_DEFS.map((d) => {
    const v = values[d.name] ?? "";
    return { name: d.name, label: d.label, secret: d.secret, group: d.group, set: !!v, hint: !v ? "" : d.secret ? (v.length > 12 ? "…" + v.slice(-4) : "set") : v };
  });
}

/** A free call that shows whether a key works. Never throws: the message is shown in Settings. */
export async function testKeys(c: Container, group: "meta" | "gemini"): Promise<{ ok: boolean; message: string }> {
  try {
    if (group === "gemini") return { ok: true, message: await c.gemini.check() };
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
