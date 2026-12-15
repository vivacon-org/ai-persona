import type { MediaStore } from "../modules/shared/domain/port/media-store";
import type { Config } from "../modules/shared/domain/valueobject/config";
import { CloudflareD1Provider } from "../modules/shared/infra/persistence/cloudflare-d1-provider.ts";
import type { D1Database } from "../modules/shared/infra/persistence/model/d1-database";
import { KV_MAX_AGE_DAYS, KvMediaStore } from "../modules/shared/infra/storage/kv-media-store";
import type { KVNamespace } from "../modules/shared/infra/storage/model/kv-namespace";
import { R2MediaStore } from "../modules/shared/infra/storage/r2-media-store";
import type { R2Bucket } from "../modules/shared/infra/storage/model/r2-bucket";
import { ConsoleSink } from "../modules/shared/infra/logging/console-sink";
import { PASSWORD_ROUNDS } from "../modules/shared/infra/config/secrets";
import type { Runtime } from "../app/runtime";

/** The image store bindings: wrangler.jsonc has one of them, R2 (MEDIA) or KV (MEDIA_KV). */
export type MediaBindings = {
  MEDIA?: R2Bucket;
  MEDIA_KV?: KVNamespace;
};

/** The image store the Worker was deployed with, and how many days images live in it (null: kept). */
export function cloudflareMedia(
  env: MediaBindings,
  publicBase: string | null,
): { media: MediaStore; maxAgeDays: number | null } {
  if (env.MEDIA) return { media: new R2MediaStore(env.MEDIA, publicBase), maxAgeDays: null };
  if (env.MEDIA_KV) return { media: new KvMediaStore(env.MEDIA_KV, publicBase), maxAgeDays: KV_MAX_AGE_DAYS };
  throw new Error("No image store: add an R2 bucket (MEDIA) or a KV namespace (MEDIA_KV) to wrangler.jsonc");
}

/**
 * The Cloudflare runtime: D1, R2 or KV, logs as JSON lines (Workers Logs), light password hashing (free plan CPU).
 * Tables come from web/migrations, applied by wrangler before the Worker runs (npm run cf:deploy, cf:dev), not here.
 * The Worker has no video watermark processing backend.
 */
export async function cloudflareRuntime(env: { DB: D1Database } & MediaBindings, config: Config): Promise<Runtime> {
  const { media, maxAgeDays }: { media: MediaStore; maxAgeDays: number | null } = cloudflareMedia(
    env,
    config.publicMediaBaseUrl,
  );
  return {
    name: "cloudflare",
    database: new CloudflareD1Provider(env.DB),
    media,
    mediaMaxAgeDays: maxAgeDays,
    logSinks: [new ConsoleSink(true)],
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
    watermark: null,
  };
}
