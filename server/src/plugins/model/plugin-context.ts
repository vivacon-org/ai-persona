import type { BrowserJobs } from "@/modules/browser";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { CloudflareAiBinding } from "@/modules/shared/infra/client/model/cloudflare-ai-binding";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { HashtagCache } from "@/modules/trends";
import type { LinkedAccount } from "./linked-account";
import type { PluginConfig } from "./plugin-config";
import type { PluginState } from "./plugin-state";

/** What a plugin gets to build one persona's instance. A disabled plugin gets no credentials and no linked account. */
export type PluginContext = {
  personaId: string;
  /** Operator settings such as the Gemini gateway and the Meta API version. */
  config: PluginConfig;
  /** This plugin's own credential fields, decrypted. Never another plugin's. */
  credentials: Readonly<Record<string, string>>;
  /** The account linked through OAuth; null for a plugin without OAuth or a disabled one. */
  linkedAccount: LinkedAccount | null;
  /** This plugin's own small values for the persona (such as Meta's usage reading). */
  state: PluginState;
  /** The persona's AI rate limiter (requests per minute and per day, per model). */
  quotaLimiter: QuotaLimiter;
  /** Hashtags already looked up, and the weekly budget for new ones. */
  hashtagCache: HashtagCache;
  /** The server's own Workers AI: only for the operator, null for everyone else. */
  aiBinding: CloudflareAiBinding | null;
  /** Orders work from the user's own browser; null for a plugin without `browser` in its manifest, or a disabled one. */
  browserJobs: BrowserJobs | null;
  clock: Clock;
};
