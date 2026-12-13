import type { MediaStore } from "../../modules/shared/domain/media";
import type { Config } from "../../modules/shared/infra/config";
import { D1Sql, type D1Database } from "../../modules/shared/infra/d1-sql";
import { KV_MAX_AGE_DAYS, KvMediaStore, type KVNamespace } from "../../modules/shared/infra/kv-media-store";
import { R2MediaStore, type R2Bucket } from "../../modules/shared/infra/r2-media-store";
import { ConsoleSink } from "../../modules/shared/infra/console-sink";
import { PASSWORD_ROUNDS } from "../../modules/shared/infra/secrets";
import type { Runtime } from "../runtime";

/** The image store bindings: wrangler.jsonc has one of them, R2 (MEDIA) or KV (MEDIA_KV). */
export interface MediaBindings {
  MEDIA?: R2Bucket;
  MEDIA_KV?: KVNamespace;
}

/** The image store the Worker was deployed with, and how many days images live in it (null: kept). */
export function cloudflareMedia(env: MediaBindings, publicBase: string | null): { media: MediaStore; maxAgeDays: number | null } {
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
  const { media, maxAgeDays } = cloudflareMedia(env, config.publicMediaBaseUrl);
  return {
    name: "cloudflare",
    sql: new D1Sql(env.DB),
    media,
    mediaMaxAgeDays: maxAgeDays,
    logSinks: [new ConsoleSink(true)],
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
    watermark: null,
  };
}
