import type { TenantKeyDef } from "@/modules/accounts";
import { cloudflarePlugin } from "./cloudflare/cloudflare-plugin";
import { geminiPlugin } from "./gemini/gemini-plugin";
import { metaPlugin } from "./meta/meta-plugin";
import type { Plugin } from "./plugin";
import { tiktokPlugin } from "./tiktok/tiktok-plugin";
import { youtubePlugin } from "./youtube/youtube-plugin";

/** Every plugin compiled into the app, in the order the Integrations page shows them. Add a new plugin here. */
export const PLUGINS: readonly Plugin[] = [metaPlugin, youtubePlugin, tiktokPlugin, geminiPlugin, cloudflarePlugin];

export function findPlugin(id: string): Plugin | undefined {
  return PLUGINS.find((plugin) => plugin.manifest.id === id);
}

/** The keys a tenant may store: every plugin's credential fields, grouped by plugin id. */
export function pluginKeyDefs(plugins: readonly Plugin[] = PLUGINS): TenantKeyDef[] {
  return plugins.flatMap((plugin) =>
    plugin.manifest.credentials.map((field) => ({ ...field, group: plugin.manifest.id })),
  );
}
