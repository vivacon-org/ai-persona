import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { BridgeError } from "./bridge-error.ts";
import type { JobQueue } from "./job-queue.ts";
import { parseJobRequest } from "./job-request.ts";
import type { KeyRole, KeyStore } from "./key-store.ts";

type Env = { Variables: { caller: string } };

const MAX_BODY = 60 * 1024 * 1024;
const OUTPUT_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm"];

const side = (value: string | undefined): number | null => {
  const pixels = Number(value);
  return Number.isInteger(pixels) && pixels > 0 ? pixels : null;
};

const body = (ctx: Context<Env>): Promise<unknown> =>
  ctx.req.json<unknown>().catch(() => {
    throw new BridgeError(400, "The body must be JSON.");
  });

const text = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 500) : fallback;

export type BridgeAppDeps = { queue: JobQueue; keys: KeyStore; claimWaitMs?: number };

/** /v1/jobs is for the apps that call; /v1/worker is for the extension. Every request needs a key. */
export function bridgeApp({ queue, keys, claimWaitMs = 20_000 }: BridgeAppDeps): Hono<Env> {
  const app = new Hono<Env>();

  app.onError((error, ctx) => {
    if (error instanceof BridgeError) return ctx.json({ error: error.message }, error.status);
    console.error(error);
    return ctx.json({ error: "The bridge failed. Its window says why." }, 500);
  });
  app.notFound((ctx) => ctx.json({ error: "Not found" }, 404));

  app.use("/v1/*", async (ctx, next) => {
    const key = /^Bearer (\S+)$/.exec(ctx.req.header("authorization") ?? "")?.[1];
    const entry = key ? keys.find(key) : null;
    if (!entry) return ctx.json({ error: "Wrong or missing key." }, 401);
    const needed: KeyRole | null = ctx.req.path.startsWith("/v1/jobs")
      ? "caller"
      : ctx.req.path.startsWith("/v1/worker")
        ? "extension"
        : null;
    if (needed && entry.role !== needed) return ctx.json({ error: "This key is not for this." }, 403);
    ctx.set("caller", entry.name);
    return next();
  });
  app.use("/v1/*", bodyLimit({ maxSize: MAX_BODY, onError: (ctx) => ctx.json({ error: "Too large" }, 413) }));

  app.get("/v1/status", (ctx) => ctx.json(queue.status()));
  app.get("/v1/worker/status", (ctx) => ctx.json(queue.status()));

  app.post("/v1/jobs", async (ctx) =>
    ctx.json(await queue.create(ctx.get("caller"), parseJobRequest(await body(ctx))), 202),
  );
  app.get("/v1/jobs/:id", async (ctx) => ctx.json(await queue.find(ctx.get("caller"), ctx.req.param("id"))));
  app.delete("/v1/jobs/:id", (ctx) => ctx.json(queue.cancel(ctx.get("caller"), ctx.req.param("id"))));
  app.get("/v1/jobs/:id/output", async (ctx) => {
    const { bytes, output } = await queue.collect(ctx.get("caller"), ctx.req.param("id"));
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": output.mimeType, "content-length": String(bytes.length) },
    });
  });

  app.post("/v1/worker/claim", async (ctx) => {
    const { worker } = Object(await body(ctx)) as Record<string, unknown>;
    const job = await queue.next(text(worker, "tab"), claimWaitMs, ctx.req.raw.signal);
    return ctx.json({ job });
  });
  app.post("/v1/worker/jobs/:id/output", async (ctx) => {
    const mimeType = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim() ?? "";
    if (!OUTPUT_TYPES.includes(mimeType)) throw new BridgeError(400, `Not a picture or a video: ${mimeType}`);
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new BridgeError(400, "The file is empty.");
    const { width, height } = ctx.req.query();
    await queue.finish(ctx.req.param("id"), bytes, { mimeType, width: side(width), height: side(height) });
    return ctx.json({ ok: true });
  });
  app.post("/v1/worker/jobs/:id/fail", async (ctx) => {
    const { message } = Object(await body(ctx)) as Record<string, unknown>;
    queue.fail(ctx.req.param("id"), text(message, "Flow made nothing."));
    return ctx.json({ ok: true });
  });
  app.post("/v1/worker/pause", async (ctx) => {
    const { reason } = Object(await body(ctx)) as Record<string, unknown>;
    queue.pause(text(reason, "Flow needs you."));
    return ctx.json(queue.status());
  });
  app.post("/v1/worker/resume", (ctx) => {
    queue.resume();
    return ctx.json(queue.status());
  });
  return app;
}
