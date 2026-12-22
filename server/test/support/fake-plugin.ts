import type { PluginAdapters } from "@/plugins/model/plugin-adapters";
import type { PluginCapability } from "@/plugins/model/plugin-capability";
import type { Plugin } from "@/plugins/plugin";

/** A provider the core has never heard of. Connected once its key (<ID>_API_KEY) is saved, or always. */
export function fakePlugin(
  id: string,
  capabilities: readonly PluginCapability[],
  /** Told whether it is connected, as a real plugin knows from its credentials. */
  adapters: PluginAdapters | ((connected: boolean) => PluginAdapters),
  always: boolean = false,
): Plugin {
  const key: string = `${id.toUpperCase()}_API_KEY`;
  return {
    manifest: {
      id,
      name: id.charAt(0).toUpperCase() + id.slice(1),
      category: "social",
      description: "A provider for tests.",
      credentials: [{ name: key, label: `${id} key`, secret: true }],
      capabilities,
    },
    create: ({ credentials }) => {
      const connected: boolean = always || Boolean(credentials[key]);
      return {
        connected: async () => connected,
        test: async () => "ok",
        adapters: typeof adapters === "function" ? adapters(connected) : adapters,
      };
    },
  };
}
