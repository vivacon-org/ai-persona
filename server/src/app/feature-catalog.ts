import type { PluginCapability } from "@/plugins/model/plugin-capability";

export type FeatureMode = "one" | "many";

/**
 * The parts of the app that need a provider. "one": a single provider does the work, and the customer picks which.
 * "many": every connected provider is used, and the customer may leave some out.
 */
export const FEATURES: readonly { id: PluginCapability; mode: FeatureMode }[] = [
  { id: "text-ai", mode: "one" },
  { id: "image-ai", mode: "one" },
  { id: "trends", mode: "one" },
  { id: "publish", mode: "many" },
  { id: "analytics", mode: "many" },
  { id: "inbox", mode: "many" },
];
