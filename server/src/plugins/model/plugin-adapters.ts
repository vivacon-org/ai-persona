import type { InboxChannel } from "@/modules/inbox";
import type { ImageGenerator } from "@/modules/persona";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { TiktokClient } from "@/modules/shared/infra/client/model/tiktok-client";
import type { YoutubeClient } from "@/modules/shared/infra/client/model/youtube-client";

/**
 * What a plugin hands to the core. textAi and imageAi are generic: any plugin may provide them (the first enabled one
 * wins). The social adapters are the clients the core's platform features use today (Instagram and Facebook
 * publishing, YouTube uploads, analytics per platform). inbox is a list, and every enabled plugin's channels are used.
 */
export type PluginAdapters = {
  textAi?: GeminiClient;
  imageAi?: ImageGenerator;
  metaGraph?: MetaClient;
  youtubeData?: YoutubeClient;
  tiktokVideos?: TiktokClient;
  inbox?: readonly InboxChannel[];
};
