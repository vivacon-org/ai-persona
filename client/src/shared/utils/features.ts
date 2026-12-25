import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import type { Feature, FeatureId, Network, Status } from "@/shared/types";

export const FEATURE_NAMES: Record<FeatureId, TranslationKey> = {
  "text-ai": I18N_KEYS.FEATURE_TEXT_AI,
  "image-ai": I18N_KEYS.FEATURE_IMAGE_AI,
  "video-ai": I18N_KEYS.FEATURE_VIDEO_AI,
  trends: I18N_KEYS.FEATURE_TRENDS,
  publish: I18N_KEYS.FEATURE_PUBLISH,
  analytics: I18N_KEYS.FEATURE_ANALYTICS,
  inbox: I18N_KEYS.FEATURE_INBOX,
};

export function featureOf(status: Status | null | undefined, id: FeatureId): Feature | undefined {
  return status?.capabilities.find((feature) => feature.id === id);
}

export function featureReady(status: Status | null | undefined, id: FeatureId): boolean {
  return featureOf(status, id)?.state === "ready";
}

/** Why a part of the app cannot work now and what to do about it; null when it works. */
export function featureProblem(feature: Feature): string | null {
  if (feature.state === "ready") return null;
  if (feature.state === "choice_unavailable") {
    const chosen: string[] = feature.providers.filter((provider) => provider.used).map((provider) => provider.name);
    return tr(I18N_KEYS.CHOSEN_NOT_CONNECTED, { value1: chosen.join(", ") });
  }
  return tr(I18N_KEYS.CONNECT_ONE_OF, { value1: feature.providers.map((provider) => provider.name).join(", ") });
}

/** A network's name as its plugin writes it; its id when no plugin offers it any more. */
export function networkName(status: Status | null | undefined, id: string): string {
  const networks: Network[] = status?.capabilities.flatMap((feature) => feature.networks) ?? [];
  return networks.find((network) => network.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}
