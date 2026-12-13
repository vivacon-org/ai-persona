import type { Hono } from "hono";
import type { MediaStore } from "../modules/shared/domain/port/media-store";
import type { LogSink } from "../modules/shared/infra/logging/model/log-sink";
import type { Sql } from "../modules/shared/infra/persistence/sqlite";

/** Watermark routes provided by the current runtime. */
export interface WatermarkFeature {
  readonly generalAvailable: boolean;
  readonly customAvailable: boolean;
  mount(app: Hono): void;
  check(): Promise<{ ok: boolean; message: string }>;
}

/**
 * Everything that differs between the Mac and Cloudflare, in one object.
 * Each entry point makes one (container.ts: Mac, worker/runtime.ts: Cloudflare) and gives it to buildContainer.
 * No other code asks where it runs.
 */
export interface Runtime {
  name: "mac" | "cloudflare";
  /** node:sqlite file on the Mac, D1 on Cloudflare (same SQL). */
  sql: Sql;
  /** Folder on the Mac; R2 bucket or KV namespace on Cloudflare. */
  media: MediaStore;
  /** Days a Flow image is kept before CleanupService.staleImages deletes it; null keeps images (folder, R2). */
  mediaMaxAgeDays: number | null;
  /** Where log lines go besides the database: console + daily file on the Mac, Workers Logs (console JSON) on Cloudflare. */
  logSinks: LogSink[];
  /** PBKDF2 rounds for password hashes (lighter on Cloudflare's free plan: 10 ms CPU per request). */
  passwordRounds: number;
  /** Optional watermark processing backend. */
  watermark?: WatermarkFeature | null;
}
