import type { MediaQuality } from "@/modules/shared/domain/valueobject/media-quality";

/** The operator settings a plugin may see. Never the app secret, and never another plugin's keys. */
export type PluginConfig = {
  metaGraphVersion: string;
  /** The operator's bridge to a media tool without an API of its own; null: not set up. */
  mediaBridgeUrl: string | null;
  /** The persona's choice for generated pictures and clips. Updated in place: read it on each call. */
  media: { readonly quality: MediaQuality };
  gemini: {
    /** The operator's AI Gateway in front of Gemini, if any. */
    baseUrl?: string;
    gatewayToken?: string;
    /** The persona's model settings, in the order tried. Updated in place: read them on each call. */
    textModels: readonly string[];
    limits: Readonly<Record<string, { rpm: number; rpd: number }>>;
  };
};
