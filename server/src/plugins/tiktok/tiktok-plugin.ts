import type { TiktokClient } from "./tiktok-client";
import { TiktokAnalyticsSource } from "./tiktok-analytics-source";
import { TiktokOAuthProvider } from "./tiktok-oauth-provider";
import { TiktokClientImpl } from "./tiktok-client-impl";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import { tiktokTokenSource } from "./linked-token-source";
import type { PluginInstance } from "@/plugins/model/plugin-instance";

/** A TikTok account's videos and their stats (Display API v2: user.info.basic, video.list). */
export const tiktokPlugin: Plugin = {
  manifest: {
    id: "tiktok",
    name: "TikTok",
    category: "social",
    description: "Read your TikTok videos and their views, likes, comments and shares.",
    docsUrl: "https://developers.tiktok.com/doc/display-api-overview",
    credentials: [{ name: "TIKTOK_ACCESS_TOKEN", label: "TikTok access token", secret: true }],
    oauth: {
      hint: "Connecting renews access automatically. A pasted access token expires after 24 hours.",
    },
    capabilities: ["analytics"],
  },
  oauth: () => new TiktokOAuthProvider(),
  create(context: PluginContext): PluginInstance {
    const pasted: string = context.credentials.TIKTOK_ACCESS_TOKEN ?? "";
    // A linked account first; without one, the pasted access token.
    const tiktokClient: TiktokClient = new TiktokClientImpl(tiktokTokenSource(context.linkedAccount, pasted));
    return {
      connected: () => tiktokClient.configured(),
      test: () => tiktokClient.check(),
      adapters: { analytics: [new TiktokAnalyticsSource(tiktokClient)] },
    };
  },
};
