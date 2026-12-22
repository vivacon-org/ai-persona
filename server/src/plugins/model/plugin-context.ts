import type { ImageGenerator } from "@/modules/persona";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { LinkedAccounts } from "./linked-accounts";

/** What a plugin gets to build one tenant's instance. A disabled plugin gets no credentials and no linked accounts. */
export type PluginContext = {
  tenantId: string;
  /** The tenant's config (operator settings such as the Gemini gateway, limits and the Meta API version). */
  config: Config;
  /** This plugin's own credential fields, decrypted. Never another plugin's. */
  credentials: Readonly<Record<string, string>>;
  /** Accounts linked through OAuth; null for a plugin without OAuth or a disabled one. */
  linkedAccounts: LinkedAccounts | null;
  /** The tenant's settings (plugin state such as Meta's usage reading). */
  settingsRepo: SettingsRepo;
  /** The tenant's AI rate limiter (requests per minute and per day, per model). */
  quotaLimiter: QuotaLimiter;
  /** The server's own image model (Workers AI binding): only for the operator, null for everyone else. */
  serverImageGenerator: ImageGenerator | null;
  clock: Clock;
};
