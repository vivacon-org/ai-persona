import { GeminiClientImpl } from "./gemini-client-impl";
import type { GeminiClient } from "./gemini-client";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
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
    const textAi: TextAi = {
      listModels: () => geminiClient.listModels(),
      json: ({ system, text, images, video, schema, temperature }) =>
        geminiClient.json([...gemini.textModels], system, text, images, schema, temperature, video),
    };
    return {
      connected: async () => geminiClient.configured,
      test: () => geminiClient.check(),
      usage: async () => {
        const used: Record<string, number> = await context.quotaLimiter.usedTodayAll();
        const models = gemini.textModels.map((model) => ({
          model,
          used: used[model] ?? 0,
          limit: gemini.limits[model] ?? null,
        }));
        return { percent: null, pausedUntil: null, models };
      },
      adapters: { textAi },
    };
  },
};
