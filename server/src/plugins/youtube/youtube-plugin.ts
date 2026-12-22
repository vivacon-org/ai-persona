import { YoutubeClientImpl } from "@/modules/shared/infra/client/youtube-client-impl";
import type { YoutubeClient } from "@/modules/shared/infra/client/model/youtube-client";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { YoutubeInboxChannel } from "./youtube-inbox-channel";

/** A YouTube channel: videos and analytics (read-only when linked), uploads with the customer's own credentials. */
export const youtubePlugin: Plugin = {
  manifest: {
    id: "youtube",
    name: "YouTube",
    category: "social",
    description: "Read your channel's videos and analytics; upload videos with your own Google credentials.",
    docsUrl: "https://developers.google.com/youtube/v3",
    credentials: [
      { name: "YOUTUBE_ACCESS_TOKEN", label: "YouTube access token", secret: true },
      { name: "YOUTUBE_CLIENT_ID", label: "YouTube client ID", secret: true },
      { name: "YOUTUBE_CLIENT_SECRET", label: "YouTube client secret", secret: true },
      { name: "YOUTUBE_REFRESH_TOKEN", label: "YouTube refresh token", secret: true },
    ],
    oauth: {
      provider: "youtube",
      hint: "Or paste your own YouTube OAuth credentials below.",
    },
    capabilities: ["analytics", "publish", "inbox"],
  },
  create(context: PluginContext): PluginInstance {
    const { credentials, linkedAccounts } = context;
    // The customer's own credentials win; otherwise the channel linked through OAuth.
    const youtubeClient: YoutubeClient = new YoutubeClientImpl(
      {
        token: credentials.YOUTUBE_ACCESS_TOKEN ?? "",
        clientId: credentials.YOUTUBE_CLIENT_ID ?? "",
        clientSecret: credentials.YOUTUBE_CLIENT_SECRET ?? "",
        refreshToken: credentials.YOUTUBE_REFRESH_TOKEN ?? "",
      },
      undefined,
      linkedAccounts
        ? {
            linked: () => linkedAccounts.linked("youtube"),
            token: (rejected) => linkedAccounts.token("youtube", rejected),
          }
        : null,
    );
    return {
      test: () => youtubeClient.check(),
      adapters: { youtubeData: youtubeClient, inbox: [new YoutubeInboxChannel(youtubeClient)] },
    };
  },
};
