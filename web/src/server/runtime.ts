import type { Hono } from "hono";
import type { MediaStore } from "../domain/ports";
import type { LogSink } from "../infra/log";
import type { Sql } from "../infra/sqlite";

/** Optional self-contained watermark removal plugin (enabled locally via FEATURE_WATERMARK_REMOVAL; null on Cloudflare & CI). */
export interface WatermarkFeature {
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
  /** Optional watermark removal feature (loaded only when FEATURE_WATERMARK_REMOVAL is enabled). */
  watermark?: WatermarkFeature | null;
}
