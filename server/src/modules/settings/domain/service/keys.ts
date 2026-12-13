import type { Config } from "../../../shared/domain/valueobject/config";
import type { KeyTestDeps } from "../port/key-test-deps";
import { KEY_DEFS, type KeyGroup, type KeyInfo } from "../valueobject/key-info";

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
