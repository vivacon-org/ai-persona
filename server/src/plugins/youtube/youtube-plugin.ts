import { YoutubeClientImpl } from "./youtube-client-impl";
import type { YoutubeClient } from "./youtube-client";
import type { Plugin } from "@/plugins/plugin";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { YoutubeAnalyticsSource } from "./youtube-analytics-source";
import { YoutubeOAuthProvider } from "./youtube-oauth-provider";
import { YoutubeInboxChannel } from "./youtube-inbox-channel";
import { YoutubePublisher } from "./youtube-publisher";

/** A YouTube channel: uploads, analytics and comments (replies only with the customer's own credentials). */
export const youtubePlugin: Plugin = {
  manifest: {
    id: "youtube",
    name: "YouTube",
    category: "social",
    description:
      "Upload Shorts, and read your channel's videos, analytics and comments; reply with your own Google credentials.",
    docsUrl: "https://developers.google.com/youtube/v3",
    credentials: [
      { name: "YOUTUBE_ACCESS_TOKEN", label: "YouTube access token", secret: true },
      { name: "YOUTUBE_CLIENT_ID", label: "YouTube client ID", secret: true },
      { name: "YOUTUBE_CLIENT_SECRET", label: "YouTube client secret", secret: true },
      { name: "YOUTUBE_REFRESH_TOKEN", label: "YouTube refresh token", secret: true },
    ],
    oauth: {
      hint: "Linked before uploads were possible? Connect again to allow them. Or paste your own YouTube OAuth credentials below.",
    },
    capabilities: ["publish", "analytics", "inbox"],
  },
  oauth: () => new YoutubeOAuthProvider(),
  create(context: PluginContext): PluginInstance {
    const { credentials, linkedAccount } = context;
    // The customer's own credentials win; otherwise the channel linked through OAuth.
    const youtubeClient: YoutubeClient = new YoutubeClientImpl(
      {
        token: credentials.YOUTUBE_ACCESS_TOKEN ?? "",
        clientId: credentials.YOUTUBE_CLIENT_ID ?? "",
        clientSecret: credentials.YOUTUBE_CLIENT_SECRET ?? "",
        refreshToken: credentials.YOUTUBE_REFRESH_TOKEN ?? "",
      },
      undefined,
      linkedAccount,
    );
    return {
      connected: () => youtubeClient.ready(),
      test: () => youtubeClient.check(),
      adapters: {
        publishers: [new YoutubePublisher(youtubeClient, linkedAccount)],
        analytics: [new YoutubeAnalyticsSource(youtubeClient)],
        inbox: [new YoutubeInboxChannel(youtubeClient)],
      },
    };
  },
};
