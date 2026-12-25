import type { PersonaKeys } from "@/modules/accounts";
import type { Config } from "@/modules/shared/domain/valueobject/config";

/**
 * One persona's config: the server's, with its own copies of everything the tuning settings change in place (models,
 * limits, trend timing). Third-party keys are not here: each plugin gets its own from the persona's saved keys.
 */
export function personaConfig(base: Config, keys: PersonaKeys, legacy: boolean): Config {
  return {
    ...base,
    // The OAuth apps (client, secret, callback) are the operator's; each persona links its own accounts with them.
    socialOAuth: { ...base.socialOAuth },
    gemini: {
      ...base.gemini,
      apiKey: keys.GEMINI_API_KEY ?? "",
      textModels: [...base.gemini.textModels],
      limits: structuredClone(base.gemini.limits),
    },
    media: { ...base.media },
    imageGen: {
      refDir: legacy ? (base.imageGen?.refDir ?? "") : "",
    },
    trends: { ...base.trends },
    features: { ...base.features },
  };
}
