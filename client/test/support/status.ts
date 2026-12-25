import type { Feature, FeatureId, FeatureProvider, Network, Status } from "@/shared/types";

export const NETWORKS: Network[] = [
  { id: "instagram", name: "Instagram", connected: true },
  { id: "facebook", name: "Facebook", connected: true },
  { id: "youtube", name: "YouTube", connected: true },
  { id: "tiktok", name: "TikTok", connected: true },
];

export function provider(id: string, name: string, overrides: Partial<FeatureProvider> = {}): FeatureProvider {
  return { id, name, enabled: true, connected: true, used: true, ...overrides };
}

export function feature(id: FeatureId, overrides: Partial<Feature> = {}): Feature {
  const mode: Feature["mode"] = ["text-ai", "image-ai", "video-ai", "trends"].includes(id) ? "one" : "many";
  const networks: Network[] = mode === "many" ? NETWORKS : [];
  const providers: FeatureProvider[] = [provider("acme", "Acme")];
  return {
    id,
    mode,
    optional: id === "video-ai",
    state: "ready",
    chosen: false,
    providers,
    networks,
    ...overrides,
  };
}

/** A status where every part of the app works, unless told otherwise. */
export function statusOf(overrides: Partial<Status> = {}, features: Feature[] = []): Status {
  const ids: FeatureId[] = ["text-ai", "image-ai", "video-ai", "trends", "publish", "analytics", "inbox"];
  return {
    services: [],
    capabilities: ids.map((id) => features.find((one) => one.id === id) ?? feature(id)),
    hashtagsThisWeek: 0,
    autoPublish: false,
    accountEveryHours: 4,
    hashtagEveryHours: 6,
    accountPriority: 50,
    quotaResetsAt: 0,
    ...overrides,
  };
}
