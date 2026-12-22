import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";

/**
 * A starting point for a new plugin (npm run plugin:new -- <id>). Not registered: copy it, then fill in the
 * manifest, build the adapters for the capabilities it implements, and make test() a free call to the service.
 */
export const templatePlugin: Plugin = {
  manifest: {
    id: "template",
    name: "Example service",
    category: "ai",
    description: "What the service does for the customer, in one sentence.",
    docsUrl: "https://example.com/docs",
    credentials: [{ name: "TEMPLATE_API_KEY", label: "Example API key", secret: true }],
    capabilities: [],
  },
  create(context: PluginContext): PluginInstance {
    const apiKey: string = context.credentials.TEMPLATE_API_KEY ?? "";
    return {
      connected: async () => apiKey !== "",
      // Replace with a free, read-only call (e.g. "who am I" or "list models") and say what it found.
      test: async () => {
        if (!apiKey) throw new Error("Set the Example API key");
        return "Key is set";
      },
      // One entry per capability in the manifest, e.g. { textAi: new ExampleTextAi(apiKey) }.
      adapters: {},
    };
  },
};
