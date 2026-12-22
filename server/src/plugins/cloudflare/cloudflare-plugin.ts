import { CloudflareImageGenerator, type ImageGenerator } from "@/modules/persona";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";

/** Cloudflare Workers AI: images of the persona in Studio and the Persona tab (image AI). */
export const cloudflarePlugin: Plugin = {
  manifest: {
    id: "cloudflare",
    name: "Cloudflare Workers AI (images)",
    category: "ai",
    description:
      "Generates images of your persona. Needs a Cloudflare account ID and an API token with Workers AI access.",
    docsUrl: "https://developers.cloudflare.com/workers-ai/",
    credentials: [
      { name: "CLOUDFLARE_ACCOUNT_ID", label: "Cloudflare account ID", secret: false },
      { name: "CLOUDFLARE_API_TOKEN", label: "Cloudflare API token (Workers AI)", secret: true },
    ],
    capabilities: ["image-ai"],
  },
  create(context: PluginContext): PluginInstance {
    const accountId: string = context.credentials.CLOUDFLARE_ACCOUNT_ID ?? "";
    const apiToken: string = context.credentials.CLOUDFLARE_API_TOKEN ?? "";
    // The customer's own account over REST; the operator may fall back to the server's Workers AI binding.
    const imageGenerator: ImageGenerator | null =
      accountId && apiToken
        ? new CloudflareImageGenerator({ rest: { accountId, apiToken } })
        : context.serverImageGenerator;
    return {
      test: async () => {
        if (!imageGenerator?.check) throw new Error("Set the Cloudflare account ID and API token");
        return imageGenerator.check();
      },
      adapters: imageGenerator ? { imageAi: imageGenerator } : {},
    };
  },
};
