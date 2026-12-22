import { SocialOAuth, type SocialOAuthDeps } from "@/modules/settings/infra/client/social-oauth";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { MetaOAuthProvider } from "@/plugins/meta/meta-oauth-provider";
import { tiktokTokenSource } from "@/plugins/tiktok/linked-token-source";
import type { TiktokTokenSource } from "@/plugins/tiktok/tiktok-token-source";
import { TiktokOAuthProvider } from "@/plugins/tiktok/tiktok-oauth-provider";
import { YoutubeOAuthProvider } from "@/plugins/youtube/youtube-oauth-provider";

/** The linking engine with the real providers. */
export function socialOAuth(
  settingsRepo: SocialOAuthDeps["settingsRepo"],
  config: Config,
  fetcher: typeof fetch,
  over: Partial<SocialOAuthDeps> = {},
): SocialOAuth {
  return new SocialOAuth({
    settingsRepo,
    config,
    fetcher,
    providers: [new TiktokOAuthProvider(), new YoutubeOAuthProvider(), new MetaOAuthProvider(config.meta.version)],
    personaId: "owner",
    personaKeys: null,
    webhookAccounts: null,
    keys: {},
    ...over,
  });
}

/** The linked TikTok account as the TikTok plugin sees it. */
export function linkedTiktok(oauth: SocialOAuth): TiktokTokenSource {
  return tiktokTokenSource(
    {
      linked: () => oauth.linked("tiktok"),
      scope: () => oauth.scope("tiktok"),
      token: (rejected) => oauth.token("tiktok", rejected),
    },
    "",
  );
}
