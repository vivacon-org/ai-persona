import type { TenantKeys } from "@/modules/accounts";
import type { Config } from "@/modules/shared/domain/valueobject/config";

/**
 * One tenant's config: the server's config with the tenant's own API keys, and its own copies of everything the
 * tuning settings change in place (models, limits, trend timing). Third-party keys only ever come from the tenant's
 * own saved keys (Settings → Connections), never from the server's environment.
 */
export function tenantConfig(base: Config, keys: TenantKeys, legacy: boolean): Config {
  return {
    ...base,
    meta: {
      ...base.meta,
      token: keys.META_ACCESS_TOKEN ?? "",
      igUserId: keys.META_IG_USER_ID ?? "",
      pageId: keys.META_PAGE_ID ?? "",
    },
    youtube: {
      token: keys.YOUTUBE_ACCESS_TOKEN ?? "",
      clientId: keys.YOUTUBE_CLIENT_ID ?? "",
      clientSecret: keys.YOUTUBE_CLIENT_SECRET ?? "",
      refreshToken: keys.YOUTUBE_REFRESH_TOKEN ?? "",
    },
    tiktok: { token: keys.TIKTOK_ACCESS_TOKEN ?? "" },
    // The TikTok, Google and Meta OAuth apps (client, secret, callback) are the operator's; each tenant links its own
    // accounts with them. A tenant's own YouTube credentials above take precedence over a linked channel; a linked
    // Meta Page is saved as the tenant's Meta keys above.
    socialOAuth: {
      tiktok: { ...base.socialOAuth.tiktok },
      youtube: { ...base.socialOAuth.youtube },
      meta: { ...base.socialOAuth.meta },
    },
    gemini: {
      ...base.gemini,
      apiKey: keys.GEMINI_API_KEY ?? "",
      textModels: [...base.gemini.textModels],
      limits: structuredClone(base.gemini.limits),
    },
    imageGen: {
      accountId: keys.CLOUDFLARE_ACCOUNT_ID ?? "",
      apiToken: keys.CLOUDFLARE_API_TOKEN ?? "",
      refDir: legacy ? (base.imageGen?.refDir ?? "") : "",
    },
    trends: { ...base.trends },
    features: { ...base.features },
  };
}
