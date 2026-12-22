import type { TiktokClient } from "@/modules/shared/infra/client/model/tiktok-client";
import { TiktokClientImpl } from "@/modules/shared/infra/client/tiktok-client-impl";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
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
      provider: "tiktok",
      hint: "Connecting renews access automatically. A pasted access token expires after 24 hours.",
    },
    capabilities: ["analytics"],
  },
  create(context: PluginContext): PluginInstance {
    const pasted: string = context.credentials.TIKTOK_ACCESS_TOKEN ?? "";
    const linkedAccounts = context.linkedAccounts;
    // A linked account first; without one, the pasted access token.
    const tiktokClient: TiktokClient = new TiktokClientImpl({
      canReadVideos: async () =>
        linkedAccounts && (await linkedAccounts.linked("tiktok")) ? linkedAccounts.canReadVideos() : Boolean(pasted),
      videoAccess: async () =>
        linkedAccounts && (await linkedAccounts.linked("tiktok")) ? linkedAccounts.videoAccess() : pasted || null,
    });
    return { test: () => tiktokClient.check(), adapters: { tiktokVideos: tiktokClient } };
  },
};
