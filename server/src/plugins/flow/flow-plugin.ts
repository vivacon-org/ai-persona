import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { FlowBridgeClient } from "./flow-bridge-client";
import { FlowImageGenerator } from "./flow-image-generator";
import { FlowVideoGenerator } from "./flow-video-generator";

/**
 * Google Flow has no API. flow-bridge/ works the user's own signed-in Flow tab through a Chrome extension, and this
 * plugin orders pictures and videos from it.
 */
export const flowPlugin: Plugin = {
  manifest: {
    id: "flow",
    name: "Google Flow (your Chrome)",
    category: "ai",
    description:
      "Makes pictures and videos in your own Google Flow tab with the Flow bridge extension. It uses your Flow credits. " +
      "Google may limit or close an account that is automated.",
    docsUrl: "https://flow.google.com/",
    credentials: [{ name: "FLOW_BRIDGE_KEY", label: "Flow bridge key", secret: true }],
    capabilities: ["image-ai", "video-ai"],
  },
  create(context: PluginContext): PluginInstance {
    const client: FlowBridgeClient = new FlowBridgeClient(
      context.config.mediaBridgeUrl,
      context.credentials.FLOW_BRIDGE_KEY ?? "",
    );
    return {
      connected: async () => client.configured,
      test: () => client.check(),
      adapters: { imageAi: new FlowImageGenerator(client), videoAi: new FlowVideoGenerator(client) },
    };
  },
};
