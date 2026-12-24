import { MetaClientImpl } from "./meta-client-impl";
import type { MetaClient } from "./meta-client";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { FacebookInboxChannel } from "./facebook-inbox-channel";
import { FacebookPublisher } from "./facebook-publisher";
import { InstagramInboxChannel } from "./instagram-inbox-channel";
import { InstagramInsightsFeed } from "./instagram-insights-feed";
import { InstagramPublisher } from "./instagram-publisher";
import { InstagramVideoDownloader } from "./instagram-video-downloader";
import { MetaAnalyticsSource } from "./meta-analytics-source";
import { MetaOAuthProvider } from "./meta-oauth-provider";
import { MetaTrendFeed } from "./meta-trend-feed";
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
      hint: "Connecting fills in the Meta keys below. Or paste your own token and IDs instead.",
    },
    capabilities: ["publish", "analytics", "trends", "inbox"],
  },
  webhook: metaWebhook,
  oauth: (config) => new MetaOAuthProvider(config.metaGraphVersion),
  create(context: PluginContext): PluginInstance {
    const pageId: string = context.credentials.META_PAGE_ID ?? "";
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
      connected: async () => metaClient.configured,
      test: () => metaClient.check(),
      usage: async () => ({ percent: metaClient.usage, pausedUntil: metaClient.pausedUntil, models: [] }),
      sync: (force) => metaClient.sync(force),
      adapters: {
        trends: new MetaTrendFeed(metaClient, context.hashtagCache),
        videoDownloader: new InstagramVideoDownloader(),
        publishers: [new InstagramPublisher(metaClient), new FacebookPublisher(metaClient, pageId)],
        insights: [new InstagramInsightsFeed(metaClient)],
        analytics: [
          new MetaAnalyticsSource("instagram", metaClient, pageId),
          new MetaAnalyticsSource("facebook", metaClient, pageId),
        ],
        inbox: [new InstagramInboxChannel(metaClient), new FacebookInboxChannel(metaClient, pageId)],
      },
    };
  },
};
