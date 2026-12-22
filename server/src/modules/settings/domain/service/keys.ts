import type { KeyTestDeps } from "@/modules/settings/domain/port/key-test-deps";
import type { KeyGroup } from "@/modules/settings/domain/valueobject/key-info";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** A free call that shows whether a key works. Never throws: the message is shown in Settings. */
export async function testKeys(deps: KeyTestDeps, group: KeyGroup): Promise<{ ok: boolean; message: string }> {
  try {
    if (group === "meta") return { ok: true, message: await deps.metaClient.check() };
    if (group === "youtube") return { ok: true, message: await deps.youtubeClient.check() };
    if (group === "tiktok") return { ok: true, message: await deps.tiktokClient.check() };
    if (group === "gemini") return { ok: true, message: await deps.geminiClient.check() };
    if (group === "cloudflare") {
      if (!deps.imageGenerator?.check) return { ok: false, message: "Set the Cloudflare account ID and API token" };
      return { ok: true, message: await deps.imageGenerator.check() };
    }
    return { ok: false, message: "Unknown key group" };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}
