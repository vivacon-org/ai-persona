import type { Config } from "../infra/config";
import { D1Sql, R2MediaStore, type D1Database, type R2Bucket } from "../infra/cloudflare";
import { ConsoleSink } from "../infra/log";
import { PASSWORD_ROUNDS } from "../infra/secrets";
import type { Runtime } from "../server/runtime";

/**
 * The Cloudflare runtime: D1, R2, logs as JSON lines (Workers Logs), light password hashing (free plan CPU).
 * Tables come from web/migrations, applied by wrangler before the Worker runs (npm run cf:deploy, cf:dev), not here.
 */
export async function cloudflareRuntime(env: { DB: D1Database; MEDIA: R2Bucket }, config: Config): Promise<Runtime> {
  return {
    name: "cloudflare",
    sql: new D1Sql(env.DB),
    media: new R2MediaStore(env.MEDIA, config.publicMediaBaseUrl),
    logSinks: [new ConsoleSink(true)],
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
  };
}
