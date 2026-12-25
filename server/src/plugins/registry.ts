import type { PersonaKeyDef } from "@/modules/accounts";
import { cloudflarePlugin } from "./cloudflare/cloudflare-plugin";
import { flowPlugin } from "./flow/flow-plugin";
import { geminiPlugin } from "./gemini/gemini-plugin";
import { metaPlugin } from "./meta/meta-plugin";
import type { Plugin } from "./plugin";
import { tiktokPlugin } from "./tiktok/tiktok-plugin";
import { youtubePlugin } from "./youtube/youtube-plugin";

/**
 * Every plugin compiled into the app, in the order the Integrations page shows them. Add a new plugin here.
 * Until the customer chooses, the first connected one does a part of the app that needs a single provider. Cloudflare
 * comes before Gemini so that a Gemini key connected for texts does not start to make pictures the customer pays for.
 * Flow is last: it needs an open tab on the user's computer, so it works only when chosen or when nothing else can.
 */
export const PLUGINS: readonly Plugin[] = [
  metaPlugin,
  youtubePlugin,
  tiktokPlugin,
  cloudflarePlugin,
  geminiPlugin,
  flowPlugin,
];

/** The keys a persona may store: every plugin's credential fields, grouped by plugin id. */
export function pluginKeyDefs(plugins: readonly Plugin[] = PLUGINS): PersonaKeyDef[] {
  return plugins.flatMap((plugin) =>
    plugin.manifest.credentials.map((field) => ({
      ...field,
      group: plugin.manifest.id,
      // An AI service works for the user; a social account is the persona's.
      shared: plugin.manifest.category === "ai",
    })),
  );
}
