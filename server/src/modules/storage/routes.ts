import type { Hono } from "hono";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectStringArray } from "@/modules/shared/infra/http/request-validators";
import type { StorageService } from "./domain/service/storage-service";

/** Settings → Storage: how much the account stores, the open persona's files, and deleting them. */
export function storageRoutes(app: Hono, { storageService }: { storageService: StorageService }): void {
  app.get("/api/storage", async (ctx) => {
    const [usage, page] = await Promise.all([
      storageService.usage(),
      storageService.list(ctx.req.query("after") || null),
    ]);
    return ctx.json({ ...usage, ...page });
  });
  app.post(
    "/api/storage/delete",
    jsonBody((data) => ({ files: expectStringArray(data, "files") })),
    async (ctx) => ctx.json(await storageService.remove(ctx.req.valid("json").files)),
  );
}
