/** The operator settings a plugin may see. Never the app secret, and never another plugin's keys. */
export type PluginConfig = {
  metaGraphVersion: string;
  gemini: {
    /** The operator's AI Gateway in front of Gemini, if any. */
    baseUrl?: string;
    gatewayToken?: string;
    /** The persona's model settings, in the order tried. Updated in place: read them on each call. */
    textModels: readonly string[];
    limits: Readonly<Record<string, { rpm: number; rpd: number }>>;
  };
};
