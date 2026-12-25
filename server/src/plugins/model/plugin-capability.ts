/** What the core can ask of a plugin. The set is owned by the core; a plugin declares the ones it implements. */
export type PluginCapability = "publish" | "analytics" | "trends" | "inbox" | "text-ai" | "image-ai" | "video-ai";
