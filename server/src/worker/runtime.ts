import type { D1Database } from "@cloudflare/workers-types";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { CloudflareD1Provider } from "@/modules/shared/infra/persistence/cloudflare-d1-provider.ts";
import { KV_MAX_AGE_DAYS, KvMediaStore } from "@/modules/shared/infra/storage/kv-media-store";
import { R2MediaStore } from "@/modules/shared/infra/storage/r2-media-store";
import { ConsoleSink } from "@/modules/shared/infra/logging/console-sink";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import type { CloudflareAiBinding } from "@/modules/shared/infra/client/model/cloudflare-ai-binding";
import type { Runtime } from "@/app/runtime";
import type { CloudflareEnv, MediaBindings } from "./bindings/cloudflare-env";
import type { RequestLimiter } from "@/modules/shared/domain/port/request-limiter";
import { CloudflareRequestLimiter } from "./cloudflare-request-limiter";

/** The image store the Worker was deployed with, and how many days images live in it (null: kept). */
export function cloudflareMedia(
  env: MediaBindings,
  publicBase: string | null,
): { media: MediaFolderStore; maxAgeDays: number | null } {
  if (env.MEDIA) return { media: new R2MediaStore(env.MEDIA, publicBase), maxAgeDays: null };
  if (env.MEDIA_KV) return { media: new KvMediaStore(env.MEDIA_KV, publicBase), maxAgeDays: KV_MAX_AGE_DAYS };
  throw new Error("No image store: add an R2 bucket (MEDIA) or a KV namespace (MEDIA_KV) to wrangler.jsonc");
}

/** The flood limit, or null when the Worker was deployed without its binding. */
export function cloudflareRequestLimiter(env: Pick<CloudflareEnv, "REQUEST_LIMITER">): RequestLimiter | null {
  return env.REQUEST_LIMITER ? new CloudflareRequestLimiter(env.REQUEST_LIMITER) : null;
}

/**
 * The Cloudflare runtime: D1, R2 or KV, logs as JSON lines (Workers Logs), light password hashing (free plan CPU).
 * Tables come from server/migrations, applied by wrangler before the Worker runs (npm run cf:deploy, cf:dev), not here.
 * The Worker has no video watermark processing backend.
 */
export function cloudflareRuntime(
  env: { DB: D1Database; AI?: CloudflareAiBinding } & MediaBindings &
    Pick<CloudflareEnv, "REQUEST_LIMITER" | "USER_REQUEST_LIMITER">,
  config: Config,
): Runtime {
  const { media, maxAgeDays }: { media: MediaFolderStore; maxAgeDays: number | null } = cloudflareMedia(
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
    // Set by Cloudflare itself: a client cannot send its own value.
    clientIp: (ctx) => ctx.req.header("cf-connecting-ip") ?? null,
    requestLimiter: cloudflareRequestLimiter(env),
    userRequestLimiter: env.USER_REQUEST_LIMITER ? new CloudflareRequestLimiter(env.USER_REQUEST_LIMITER) : null,
    watermark: null,
    aiBinding: env.AI ?? null,
  };
}
