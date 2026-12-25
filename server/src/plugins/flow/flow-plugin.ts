import type { BrowserJobs } from "@/modules/browser";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { FlowImageGenerator } from "./flow-image-generator";
import { FLOW } from "./flow-service";
import { FlowVideoGenerator } from "./flow-video-generator";
import { NO_BROWSER } from "./no-browser";

/**
 * Google Flow has no API. The extension in flow-bridge/ works the user's own signed-in Flow tab, and this plugin orders
 * pictures and videos from it.
 */
export const flowPlugin: Plugin = {
  manifest: {
    id: "flow",
    name: "Google Flow (your Chrome)",
    category: "ai",
    description:
      "Makes pictures and videos in your own Google Flow tab with the Flow bridge extension. It uses your Flow credits. " +
      "Google may limit or close an account that is automated.",
    docsUrl: "https://github.com/vivacon-org/ai-persona/blob/main/flow-bridge/README.md",
    credentials: [],
    browser: true,
    capabilities: ["image-ai", "video-ai"],
  },
  create({ browserJobs }: PluginContext): PluginInstance {
    const jobs: BrowserJobs = browserJobs ?? NO_BROWSER;
    return {
      connected: () => jobs.connected(),
      test: () => jobs.check(FLOW),
      adapters: { imageAi: new FlowImageGenerator(jobs), videoAi: new FlowVideoGenerator(jobs) },
    };
  },
};
