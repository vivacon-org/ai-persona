/** The operator settings a plugin may see. Never the app secret, and never another plugin's keys. */
export type PluginConfig = {
  metaGraphVersion: string;
  /** The operator's AI Gateway in front of Gemini, if any. */
  gemini: { baseUrl?: string; gatewayToken?: string };
};
