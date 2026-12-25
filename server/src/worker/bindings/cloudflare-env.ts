import type { D1Database, Fetcher, KVNamespace, Queue, R2Bucket, RateLimit } from "@cloudflare/workers-types";
import type { CloudflareAiBinding } from "../../modules/shared/infra/client/model/cloudflare-ai-binding";
import type { Platform } from "../../modules/publishing";

/**
 * Mapping between `server/wrangler.jsonc` bindings and their official `@cloudflare/workers-types` types.
 *
 * There is no implementation for any of these bindings in this repo:
 * Cloudflare's runtime reads `wrangler.jsonc` (+ deployed secrets) and builds the `env` object
 * passed into `fetch`, `scheduled`, and `queue` in `../index.ts`.
 *
 * Run `npm run cf:types` after editing `server/wrangler.jsonc` to refresh `server/worker-configuration.d.ts`.
 */

/** What a job does: one source, one insight, one publish, one analytics sync, one inbox sync, one step of an Autopilot post, or one persona's hourly planning. */
export type QueueWork =
  | { sourceId: string }
  | { insightPubId: string }
  | { publishId: string }
  | { analyticsPlatform: Platform }
  | { inboxSync: true }
  | { autopilotRunId: string }
  | { hourly: true };

/**
 * Job payloads sent through the `FETCH_QUEUE` Cloudflare Queue (one job per message), each for one persona.
 * Messages queued before there were several personas name none: they belong to the owner persona.
 */
export type QueueJob = QueueWork & {
  personaId?: string;
  /** The same id in messages queued by a version before migration 0030. Without it they would run for the owner. */
  tenantId?: string;
};

/**
 * Built-in Cloudflare storage bindings configured in `wrangler.jsonc` (one of the two):
 *   - R2 (`r2_buckets[].binding: "MEDIA"`)
 *   - KV (`kv_namespaces[].binding: "MEDIA_KV"`)
 */
export type MediaBindings = {
  MEDIA?: Pick<R2Bucket, "get" | "put" | "delete" | "list">;
  MEDIA_KV?: Pick<KVNamespace, "get" | "put" | "delete" | "list">;
};

/**
 * Full `env` object injected by Cloudflare's runtime from `server/wrangler.jsonc` + secrets.
 * String `vars` come directly from the Wrangler-generated `Env` (`server/worker-configuration.d.ts`);
 * runtime bindings are explicitly typed from `@cloudflare/workers-types` so they don't collide with `@types/node`.
 */
export type CloudflareEnv = Omit<
  Env,
  "DB" | "FETCH_QUEUE" | "ASSETS" | "MEDIA" | "MEDIA_KV" | "AI" | "REQUEST_LIMITER" | "USER_REQUEST_LIMITER"
> &
  MediaBindings & {
    /** Cloudflare built-in D1 SQL client (`d1_databases[].binding: "DB"` in wrangler.jsonc). */
    DB: D1Database;
    /** Cloudflare built-in Queue producer (`queues.producers[].binding: "FETCH_QUEUE"` in wrangler.jsonc). */
    FETCH_QUEUE: Queue<QueueJob>;
    /**
     * Cloudflare built-in Static Assets fetcher (`assets.binding: "ASSETS"` in wrangler.jsonc, serves ../client/dist).
     * Mirrors Cloudflare's `Fetcher["fetch"]`, typed with the global `Request`/`Response` to avoid colliding with `@types/node`.
     */
    ASSETS: { fetch: (...args: [request: Request]) => Promise<Response> } & Pick<Fetcher, never>;
    /** Workers AI (`ai.binding: "AI"` in wrangler.jsonc): the image model behind Studio and the Persona tab. */
    AI?: CloudflareAiBinding;
    /** Cloudflare's rate limiter (`ratelimits[].name: "REQUEST_LIMITER"` in wrangler.jsonc): the flood limit. */
    REQUEST_LIMITER?: RateLimit;
    /** The same, for one user on one device (`ratelimits[].name: "USER_REQUEST_LIMITER"`). */
    USER_REQUEST_LIMITER?: RateLimit;
    /** Secrets deployed via `npm run cf:secrets` (not listed in `wrangler.jsonc`). */
    [key: string]:
      | string
      | undefined
      | D1Database
      | CloudflareAiBinding
      | RateLimit
      | Queue<QueueJob>
      | { fetch(request: Request): Promise<Response> }
      | MediaBindings[keyof MediaBindings];
  };
