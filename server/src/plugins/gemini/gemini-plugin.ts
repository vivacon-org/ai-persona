import { GeminiClientImpl } from "@/modules/shared/infra/client/gemini-client-impl";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";

/** Google Gemini: captions, ideas and trend analysis (text AI). */
export const geminiPlugin: Plugin = {
  manifest: {
    id: "gemini",
    name: "Google Gemini",
    category: "ai",
    description: "Writes captions and ideas, and analyzes trends. Get a key at aistudio.google.com.",
    docsUrl: "https://aistudio.google.com/apikey",
    credentials: [{ name: "GEMINI_API_KEY", label: "Gemini API key", secret: true }],
    capabilities: ["text-ai"],
  },
  create(context: PluginContext): PluginInstance {
    const { gemini } = context.config;
    // Calls may go through the operator's AI Gateway (baseUrl, gatewayToken); the customer's key is still the one used.
    const geminiClient: GeminiClient = new GeminiClientImpl(
      context.credentials.GEMINI_API_KEY ?? "",
      context.quotaLimiter,
      undefined,
      gemini.baseUrl,
      gemini.gatewayToken,
    );
    return { test: () => geminiClient.check(), adapters: { textAi: geminiClient } };
  },
};
