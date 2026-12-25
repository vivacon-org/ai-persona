import type { PluginCapability } from "@/plugins/model/plugin-capability";

export type FeatureMode = "one" | "many";

/**
 * The parts of the app that need a provider. "one": a single provider does the work, and the customer picks which.
 * "many": every connected provider is used, and the customer may leave some out.
 * optional: it costs extra and the rest of the app works without it, so it is not part of setting up.
 */
export const FEATURES: readonly { id: PluginCapability; mode: FeatureMode; optional?: boolean }[] = [
  { id: "text-ai", mode: "one" },
  { id: "image-ai", mode: "one" },
  { id: "video-ai", mode: "one", optional: true },
  { id: "trends", mode: "one" },
  { id: "publish", mode: "many" },
  { id: "analytics", mode: "many" },
  { id: "inbox", mode: "many" },
];
