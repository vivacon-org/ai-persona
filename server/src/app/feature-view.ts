import type { PluginCapability } from "@/plugins/model/plugin-capability";
import type { FeatureMode } from "./feature-catalog";

/** One part of the app and the providers that can do its work, as the browser sees it. */
export type FeatureView = {
  id: PluginCapability;
  mode: FeatureMode;
  /** Not part of setting up: the rest of the app works without it. */
  optional: boolean;
  /**
   * ready: works now. not_connected: no provider for it is connected. choice_unavailable: one is connected, but not
   * the one the customer chose (the app never switches provider on its own).
   */
  state: "ready" | "not_connected" | "choice_unavailable";
  /** False while the app decides by itself. */
  chosen: boolean;
  /** used: takes part when connected. For "one", the provider doing the work, or the chosen one. */
  providers: { id: string; name: string; enabled: boolean; connected: boolean; used: boolean }[];
  /** The networks behind the used providers (publish, analytics, inbox). */
  networks: { id: string; name: string; connected: boolean }[];
};
