import type { ImageGenerator } from "@/modules/persona";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { LinkedAccounts } from "./linked-accounts";
import type { PluginConfig } from "./plugin-config";
import type { PluginState } from "./plugin-state";

/** What a plugin gets to build one tenant's instance. A disabled plugin gets no credentials and no linked accounts. */
export type PluginContext = {
  tenantId: string;
  /** Operator settings such as the Gemini gateway and the Meta API version. */
  config: PluginConfig;
  /** This plugin's own credential fields, decrypted. Never another plugin's. */
  credentials: Readonly<Record<string, string>>;
  /** Accounts linked through OAuth; null for a plugin without OAuth or a disabled one. */
  linkedAccounts: LinkedAccounts | null;
  /** This plugin's own small values for the tenant (such as Meta's usage reading). */
  state: PluginState;
  /** The tenant's AI rate limiter (requests per minute and per day, per model). */
  quotaLimiter: QuotaLimiter;
  /** The server's own image model (Workers AI binding): only for the operator, null for everyone else. */
  serverImageGenerator: ImageGenerator | null;
  clock: Clock;
};
