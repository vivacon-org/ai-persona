import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { KeyTestDeps } from "@/modules/settings/domain/port/key-test-deps";
import { KEY_DEFS, type KeyGroup, type KeyInfo } from "@/modules/settings/domain/valueobject/key-info";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** API keys are injected at runtime (.env on the Mac, wrangler secrets on Cloudflare). The browser only gets hints. */
export function keyList(config: Config): KeyInfo[] {
  const values: Record<string, string> = {
    YOUTUBE_ACCESS_TOKEN: config.youtube.token,
    YOUTUBE_CLIENT_ID: config.youtube.clientId ?? "",
    YOUTUBE_CLIENT_SECRET: config.youtube.clientSecret ?? "",
    YOUTUBE_REFRESH_TOKEN: config.youtube.refreshToken ?? "",
    TIKTOK_ACCESS_TOKEN: config.socialOAuth.tiktok.accessToken,
    TIKTOK_CLIENT_KEY: config.socialOAuth.tiktok.clientId,
    TIKTOK_CLIENT_SECRET: config.socialOAuth.tiktok.clientSecret,
    TIKTOK_REFRESH_TOKEN: config.socialOAuth.tiktok.refreshToken,
    META_ACCESS_TOKEN: config.meta.token,
    META_IG_USER_ID: config.meta.igUserId,
    META_PAGE_ID: config.meta.pageId,
    GEMINI_API_KEY: config.gemini.apiKey,
    ANTIGRAVITY_API_KEY: config.antigravity.apiKey,
  };
  return KEY_DEFS.filter((def) => def.group !== "antigravity" || config.features.watermarkGeneralTab).map((def) => {
    const value: string = values[def.name] ?? "";
    return {
      name: def.name,
      label: def.label,
      secret: def.secret,
      group: def.group,
      set: !!value,
      hint: !value ? "" : def.secret ? (value.length > 12 ? "…" + value.slice(-4) : "set") : value,
    };
  });
}

/** A free call that shows whether a key works. Never throws: the message is shown in Settings. */
export async function testKeys(deps: KeyTestDeps, group: KeyGroup): Promise<{ ok: boolean; message: string }> {
  try {
    if (group === "meta") return { ok: true, message: await deps.metaClient.check() };
    if (group === "youtube") return { ok: true, message: await deps.youtubeClient.check() };
    if (group === "tiktok") return { ok: true, message: await deps.tiktokClient.check() };
    if (group === "gemini") return { ok: true, message: await deps.geminiClient.check() };
    if (!deps.watermark?.generalAvailable) return { ok: false, message: "General watermark removal is disabled." };
    return await deps.watermark.check();
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}
