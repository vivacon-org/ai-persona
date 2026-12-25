import type { Context, Hono, MiddlewareHandler } from "hono";
import { parseBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString } from "@/modules/shared/infra/http/request-validators";
import { uploadBytes, uploadType } from "@/modules/shared/infra/http/raw-upload";
import type { BrowserWorkerService } from "./domain/service/browser-worker-service";

/** No session and no cookie here: the extension sends its key with every request. */
export const BROWSER_WORKER_PATH = "/api/browser/worker/";

export type BrowserWorkerRoutesDeps = {
  /** The persona's service for a key; null: no such key. */
  workerOf(key: string): Promise<BrowserWorkerService | null>;
  /** Counts a wrong key; throws when its network sent too many. */
  wrongKey(ctx: Context): Promise<void>;
};

const MAX_TEXT: number = 500;

const text = (ctx: Context, field: string, fallback: string): Promise<string> =>
  parseBody(ctx, (data) => expectOptionalString(data, field).trim().slice(0, MAX_TEXT) || fallback);

const side = (value: string | undefined): number | null => {
  const pixels: number = Number(value);
  return Number.isInteger(pixels) && pixels > 0 ? pixels : null;
};

/** What the extension in the user's browser asks (flow-bridge/src/extension/background.ts). */
export function browserWorkerRoutes(app: Hono, { workerOf, wrongKey }: BrowserWorkerRoutesDeps): void {
  const workers: WeakMap<Request, BrowserWorkerService> = new WeakMap();
  const withKey: MiddlewareHandler = async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    const key: string | undefined = /^Bearer (\S{1,200})$/.exec(ctx.req.header("authorization") ?? "")?.[1];
    const worker: BrowserWorkerService | null = key ? await workerOf(key) : null;
    if (!worker) {
      await wrongKey(ctx);
      return ctx.json({ error: "This key does not work. Make a new code in Settings → Connections." }, 401);
    }
    workers.set(ctx.req.raw, worker);
    return next();
  };
  const workerFor = (ctx: Context): BrowserWorkerService => {
    const worker: BrowserWorkerService | undefined = workers.get(ctx.req.raw);
    if (!worker) throw new Error("No worker for this request");
    return worker;
  };

  app.use(`${BROWSER_WORKER_PATH}*`, withKey);
  app.get(`${BROWSER_WORKER_PATH}status`, async (ctx) => ctx.json(await workerFor(ctx).status()));
  app.post(`${BROWSER_WORKER_PATH}claim`, async (ctx) =>
    ctx.json({ job: await workerFor(ctx).claim(await text(ctx, "worker", "tab"), ctx.req.raw.signal) }),
  );
  app.post(`${BROWSER_WORKER_PATH}jobs/:id/output`, async (ctx) => {
    const { width, height } = ctx.req.query();
    await workerFor(ctx).finish(ctx.req.param("id"), await uploadBytes(ctx), {
      mimeType: uploadType(ctx),
      width: side(width),
      height: side(height),
    });
    return ctx.json({ ok: true });
  });
  app.post(`${BROWSER_WORKER_PATH}jobs/:id/fail`, async (ctx) => {
    await workerFor(ctx).fail(ctx.req.param("id"), await text(ctx, "message", "Nothing was made."));
    return ctx.json({ ok: true });
  });
  app.post(`${BROWSER_WORKER_PATH}pause`, async (ctx) =>
    ctx.json(await workerFor(ctx).pause(await text(ctx, "reason", "It needs you."))),
  );
  app.post(`${BROWSER_WORKER_PATH}resume`, async (ctx) => ctx.json(await workerFor(ctx).resume()));
  app.all(`${BROWSER_WORKER_PATH}*`, (ctx) => ctx.json({ error: "Not found" }, 404));
}
