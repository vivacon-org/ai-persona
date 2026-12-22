import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { LinkedAccount } from "@/plugins/model/linked-account";
import type { TiktokTokenSource } from "./tiktok-token-source";

function hasVideoScope(scope: string | null): boolean {
  return (scope ?? "").split(/[\s,]+/).includes("video.list");
}

/** Tokens of the linked account when there is one (it must have given video.list), else the pasted token. */
export function tiktokTokenSource(account: LinkedAccount | null, pasted: string): TiktokTokenSource {
  return {
    canReadVideos: async () =>
      account && (await account.linked()) ? hasVideoScope(await account.scope()) : Boolean(pasted),
    videoAccess: async () => {
      if (!account || !(await account.linked())) return pasted || null;
      if (!hasVideoScope(await account.scope()))
        throw new DomainError("Reconnect TikTok with the video.list permission.", "unavailable");
      return (await account.token())?.token ?? null;
    },
  };
}
