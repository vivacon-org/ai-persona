import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { ImageGenerator } from "@/modules/character";
import { CloudflareImageGenerator } from "./cloudflare-image-generator";

const MISSING_KEYS: string = "Set the Cloudflare account ID and API token";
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
        : context.aiBinding
          ? new CloudflareImageGenerator({ binding: context.aiBinding })
          : null;
    return {
      connected: async () => imageGenerator !== null,
      test: async () => {
        if (!imageGenerator?.check) throw new Error(MISSING_KEYS);
        return imageGenerator.check();
      },
      adapters: {
        imageAi: imageGenerator ?? { generate: () => Promise.reject(new DomainError(MISSING_KEYS, "unavailable")) },
      },
    };
  },
};
