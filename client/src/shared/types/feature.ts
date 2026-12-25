/** The parts of the app that need a connected provider (server: app/feature-catalog.ts). */
export type FeatureId = "text-ai" | "image-ai" | "video-ai" | "trends" | "publish" | "analytics" | "inbox";

export type FeatureProvider = {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  /** Takes part when connected. */
  used: boolean;
};

/** A social network behind the used providers. Which ones exist is up to the server's plugins. */
export type Network = { id: string; name: string; connected: boolean };

/** One part of the app, who can do its work, and whether it works now. */
export type Feature = {
  id: FeatureId;
  /** one: a single provider does the work; many: every used provider does. */
  mode: "one" | "many";
  /** Not part of setting up: the rest of the app works without it. */
  optional: boolean;
  state: "ready" | "not_connected" | "choice_unavailable";
  /** False while the app decides by itself. */
  chosen: boolean;
  providers: FeatureProvider[];
  networks: Network[];
};
