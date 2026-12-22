import { MetaClientImpl } from "@/modules/shared/infra/client/meta-client-impl";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { FacebookInboxChannel } from "./facebook-inbox-channel";
import { InstagramInboxChannel } from "./instagram-inbox-channel";
import { parseMetaUsage } from "./meta-usage";
import { metaWebhook } from "./meta-webhook";

/** Instagram and a Facebook Page through the Meta Graph API: publishing, insights, analytics, hashtag trends, comments. */
export const metaPlugin: Plugin = {
  manifest: {
    id: "meta",
    name: "Meta (Instagram + Facebook)",
    category: "social",
    description: "Publish to Instagram and a Facebook Page, read insights, and follow hashtags and accounts.",
    docsUrl: "https://developers.facebook.com/docs/instagram-platform",
    credentials: [
      { name: "META_ACCESS_TOKEN", label: "Meta access token", secret: true },
      { name: "META_IG_USER_ID", label: "Instagram user ID", secret: false },
      { name: "META_PAGE_ID", label: "Facebook page ID", secret: false },
    ],
    oauth: {
      provider: "meta",
      hint: "Connecting fills in the Meta keys below. Or paste your own token and IDs instead.",
    },
    capabilities: ["publish", "analytics", "trends", "inbox"],
  },
  webhook: metaWebhook,
  create(context: PluginContext): PluginInstance {
    // The usage reading is shared through the database, so every copy of the app pauses at 90%.
    const metaClient: MetaClient = new MetaClientImpl(
      context.credentials.META_ACCESS_TOKEN ?? "",
      context.credentials.META_IG_USER_ID ?? "",
      context.config.metaGraphVersion,
      undefined,
      context.clock.now,
      {
        load: async () => parseMetaUsage(await context.state.get("usage")),
        save: (value) => context.state.set("usage", JSON.stringify(value)),
      },
    );
    return {
      test: () => metaClient.check(),
      adapters: {
        metaGraph: metaClient,
        inbox: [
          new InstagramInboxChannel(metaClient),
          new FacebookInboxChannel(metaClient, context.credentials.META_PAGE_ID ?? ""),
        ],
      },
    };
  },
};
