import type { TenantKeys } from "@/modules/accounts";
import type { Config } from "@/modules/shared/domain/valueobject/config";

/**
 * One tenant's config: the server's, with its own copies of everything the tuning settings change in place (models,
 * limits, trend timing). Third-party keys are not here: each plugin gets its own from the tenant's saved keys.
 */
export function tenantConfig(base: Config, keys: TenantKeys, legacy: boolean): Config {
  return {
    ...base,
    // The OAuth apps (client, secret, callback) are the operator's; each tenant links its own accounts with them.
    socialOAuth: { ...base.socialOAuth },
    gemini: {
      ...base.gemini,
      apiKey: keys.GEMINI_API_KEY ?? "",
      textModels: [...base.gemini.textModels],
      limits: structuredClone(base.gemini.limits),
    },
    imageGen: {
      refDir: legacy ? (base.imageGen?.refDir ?? "") : "",
    },
    trends: { ...base.trends },
    features: { ...base.features },
  };
}
