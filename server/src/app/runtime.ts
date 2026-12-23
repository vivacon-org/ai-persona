import type { Context } from "hono";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import type { LogSink } from "@/modules/shared/infra/logging/model/log-sink";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { CharacterRefStore } from "@/modules/character";
import type { CloudflareAiBinding } from "@/modules/shared/infra/client/model/cloudflare-ai-binding";
import type { Plugin } from "@/plugins/plugin";
import type { Mailer } from "@/modules/accounts";
import type { RequestLimiter } from "@/modules/shared/domain/port/request-limiter";
import type { WatermarkFeature } from "./watermark-feature";

export type { WatermarkFeature };

/**
 * Everything that differs between the Mac and Cloudflare, in one object.
 * Each entry point makes one (container.ts: Mac, worker/runtime.ts: Cloudflare) and gives it to buildContainer.
 * No other code asks where it runs.
 */
export type Runtime = {
  name: "local" | "cloudflare";
  /** node:sqlite locally, D1 on Cloudflare (same SQL). */
  database: Database;
  /** Folder on the Mac; R2 bucket or KV namespace on Cloudflare. */
  media: MediaFolderStore;
  /** Days a Flow image is kept before CleanupService.staleImages deletes it; null keeps images (folder, R2). */
  mediaMaxAgeDays: number | null;
  /** Where log lines go besides the database: console + daily file on the Mac, Workers Logs (console JSON) on Cloudflare. */
  logSinks: LogSink[];
  /** PBKDF2 rounds for password hashes (lighter on Cloudflare's free plan: 10 ms CPU per request). */
  passwordRounds: number;
  /** The address a request came from, for counting login attempts. Left out or null: not known, so not counted. */
  clientIp?: (ctx: Context) => string | null;
  /** Refuses floods from one network (request-limit.ts). Left out: no limit. */
  requestLimiter?: RequestLimiter | null;
  /** Limits one user on one device (request-limit.ts). Left out: no limit. */
  userRequestLimiter?: RequestLimiter | null;
  /** Optional watermark processing backend (owner only); General removal uses the owner's own Gemini key. */
  watermark?: ((log: Log, geminiApiKey: string) => WatermarkFeature) | null;
  /** The server's own Workers AI (only on Cloudflare), for the owner persona when it set no Cloudflare keys. */
  aiBinding?: CloudflareAiBinding | null;
  /** Replaces the plugins compiled in (tests). */
  plugins?: readonly Plugin[];
  /** Optional folder of reference images (local only, owner persona), used while no image is pinned in the Persona tab. */
  characterRefStore?: CharacterRefStore | null;
  /** Replaces the mailer chosen from the config (tests). */
  mailer?: Mailer | null;
};
