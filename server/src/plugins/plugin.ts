import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import type { PluginConfig } from "./model/plugin-config";
import type { PluginContext } from "./model/plugin-context";
import type { PluginInstance } from "./model/plugin-instance";
import type { PluginManifest } from "./model/plugin-manifest";
import type { PluginWebhook } from "./model/plugin-webhook";

/**
 * A third-party service, compiled in. A plugin is one folder under plugins/ plus one line in registry.ts.
 * See docs/PLUGINS.md.
 */
export interface Plugin {
  readonly manifest: PluginManifest;
  /** Set when the provider pushes events to the server. */
  readonly webhook?: PluginWebhook;
  /** How a user links an account. Its id is the plugin's id; set together with manifest.oauth. */
  oauth?(config: PluginConfig): OAuthProvider;
  /** Builds one persona's instance. Called on every container build, so it must not do I/O. */
  create(context: PluginContext): PluginInstance;
}
