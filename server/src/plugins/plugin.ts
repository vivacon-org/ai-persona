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
  /** Builds one tenant's instance. Called on every container build, so it must not do I/O. */
  create(context: PluginContext): PluginInstance;
}
