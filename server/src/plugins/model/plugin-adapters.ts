import type { InboxChannel } from "@/modules/inbox";
import type { ImageGenerator, VideoGenerator } from "@/modules/character";
import type { AnalyticsSource, InsightsFeed, Publisher } from "@/modules/publishing";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { TrendFeed } from "@/modules/trends";
import type { VideoDownloader } from "@/modules/studio";

/**
 * What a plugin hands to the core: implementations of the core's ports, never a provider's client. The core does not
 * know which service is behind one. Each field belongs to a capability (see plugin-capability.ts).
 */
export type PluginAdapters = {
  /** "text-ai" */
  textAi?: TextAi;
  /** "image-ai" */
  imageAi?: ImageGenerator;
  /** "video-ai" */
  videoAi?: VideoGenerator;
  /** "trends" */
  trends?: TrendFeed;
  /** Any social plugin: downloads public videos by their link. Needs no account, only the plugin turned on. */
  videoDownloader?: VideoDownloader;
  /** "publish": one per network. */
  publishers?: readonly Publisher[];
  /** "analytics": one per network. */
  analytics?: readonly AnalyticsSource[];
  /** "analytics": numbers of single posts made with the app, for networks that report them. */
  insights?: readonly InsightsFeed[];
  /** "inbox": one per network. */
  inbox?: readonly InboxChannel[];
};
