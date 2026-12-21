import type { Context, Hono, TypedResponse } from "hono";
import { body } from "@/modules/shared/infra/http/request-body";
import type { WatermarkService } from "./domain/service";
import type { WatermarkMode, WatermarkMediaSlice } from "./domain/types";
import type { CustomWatermarkScript } from "./domain/custom-scripts";
import type { FormDataEntryValue } from "undici-types";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Watermark removal routes: combined upload/URL queue, thumbnails, reorder/remove, Antigravity auth/models, and range-aware previews. */
export function watermarkRoutes(app: Hono, watermarkService: WatermarkService, mode: WatermarkMode = "general"): void {
  const base: "/api/watermark/custom" | "/api/watermark" =
    mode === "custom" ? "/api/watermark/custom" : "/api/watermark";
  if (mode === "general") {
    app.get("/api/watermark/account", async (ctx) => {
      const refresh: boolean = ctx.req.query("refresh") === "1";
      return ctx.json(await watermarkService.accountStatus(refresh));
    });

    app.post("/api/watermark/mode", async (ctx) => {
      const payload: { mode?: string } = await body<{ mode?: string }>(ctx);
      return ctx.json(await watermarkService.setAuthMode(String(payload.mode ?? "")));
    });

    app.post("/api/watermark/auth", async (ctx) => {
      const payload: { action?: string; code?: string } = await body<{ action?: string; code?: string }>(ctx);
      return ctx.json(await watermarkService.changeAuth(String(payload.action ?? ""), payload.code));
    });

    app.post("/api/watermark/items/:itemId/script-decision", async (ctx) => {
      const b: { decision?: string } = await body<{ decision?: string }>(ctx);
      return ctx.json(await watermarkService.resolveScriptDecision(ctx.req.param("itemId"), String(b.decision ?? "")));
    });

    app.post("/api/watermark/items/:itemId/script-version", async (ctx) => {
      return ctx.json(await watermarkService.updateWatermarkScriptVersion(ctx.req.param("itemId")));
    });
  }

  app.get(`${base}/scripts`, async (ctx) => ctx.json({ scripts: await watermarkService.listScripts() }));

  app.patch(`${base}/scripts/:scriptId`, async (ctx) => {
    const b: { name?: string } = await body<{ name?: string }>(ctx);
    const script: CustomWatermarkScript = await watermarkService.renameScript(
      ctx.req.param("scriptId"),
      String(b.name ?? ""),
    );
    return ctx.json({ script, scripts: await watermarkService.listScripts() });
  });

  app.get(`${base}/status`, async (ctx) => {
    const itemId: string | undefined = ctx.req.query("item") || undefined;
    const rawOffset: string = ctx.req.query("logOffset") ?? "0";
    if (!/^\d{1,12}$/.test(rawOffset)) return ctx.json({ error: "Invalid logOffset" }, 400);
    return ctx.json(await watermarkService.status(itemId, Number(rawOffset)));
  });

  app.post(`${base}/upload`, async (ctx) => {
    const contentType: string = ctx.req.header("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const form: FormData = await ctx.req.formData();
      const file: FormDataEntryValue | null = form.get("file");
      if (!(file instanceof File)) return ctx.json({ error: "Select a video or image file." }, 400);
      const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await file.arrayBuffer());
      return ctx.json(await watermarkService.uploadFile(file.name, bytes));
    }
    const rawName: string = ctx.req.header("x-file-name") ?? "";
    let filename: string = "";
    try {
      filename = decodeURIComponent(rawName);
    } catch {
      filename = rawName;
    }
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    return ctx.json(await watermarkService.uploadFile(filename, bytes));
  });

  app.post(`${base}/url`, async (ctx) => {
    const payload: { url?: string } = await body<{ url?: string }>(ctx);
    return ctx.json(await watermarkService.fetchFromUrl(String(payload.url ?? "")));
  });

  app.delete(`${base}/items/:itemId`, async (ctx) => {
    await watermarkService.removeItem(ctx.req.param("itemId"));
    return ctx.json({ removed: true });
  });

  app.post(`${base}/reorder`, async (ctx) => {
    const payload: { ids?: string[] } = await body<{ ids?: string[] }>(ctx);
    return ctx.json(await watermarkService.reorderItems(Array.isArray(payload.ids) ? payload.ids : []));
  });

  app.get(`${base}/items/:itemId/thumb`, async (ctx) => {
    const thumb: { bytes: Uint8Array; mime: string } | null = await watermarkService.readThumb(ctx.req.param("itemId"));
    if (!thumb) return ctx.json({ error: "Thumbnail unavailable" }, 404);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(thumb.bytes);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": thumb.mime,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
      },
    });
  });

  const start: (
    ctx: Context,
    itemId?: string,
  ) => Promise<Response & TypedResponse<{ started: true; count: number }, ContentfulStatusCode, "json">> = async (
    ctx: Context,
    itemId?: string,
  ) => {
    const payload: { model?: string; scriptId?: string; scriptVersion?: number; effort?: string | null } = await body<{
      model?: string;
      scriptId?: string;
      scriptVersion?: number;
      effort?: string | null;
    }>(ctx);
    return ctx.json(
      await watermarkService.start(
        {
          ...(payload.model !== undefined ? { model: payload.model } : {}),
          ...(payload.scriptId !== undefined ? { scriptId: payload.scriptId } : {}),
          ...(payload.scriptVersion !== undefined ? { scriptVersion: payload.scriptVersion } : {}),
          effort: payload.effort ?? null,
        },
        itemId,
      ),
    );
  };
  app.post(`${base}/start`, (ctx) => start(ctx));
  app.post(`${base}/items/:itemId/retry`, (ctx) => start(ctx, ctx.req.param("itemId")));

  app.post(`${base}/stop`, async (ctx) => ctx.json(await watermarkService.stop()));
  app.post(`${base}/items/:itemId/stop`, async (ctx) => ctx.json(await watermarkService.stop(ctx.req.param("itemId"))));

  app.get(`${base}/media/:itemId/:which`, async (ctx) => {
    const which: string = ctx.req.param("which");
    if (which !== "before" && which !== "after") return ctx.json({ error: "Not found" }, 404);
    const slice: WatermarkMediaSlice | null = await watermarkService.readMedia(
      ctx.req.param("itemId"),
      which,
      ctx.req.header("range"),
    );
    if (!slice) return ctx.json({ error: "Media unavailable" }, 404);
    const headers: Record<string, string> = {
      "Content-Type": slice.mime,
      "Content-Length": String(slice.bytes.byteLength),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };
    if (slice.partial) {
      headers["Content-Range"] = `bytes ${slice.start}-${slice.end}/${slice.total}`;
    }
    if (ctx.req.query("download") === "1") {
      const safe: string = slice.name.replace(/["\\\r\n]/g, "_");
      headers["Content-Disposition"] = `attachment; filename="${safe}"`;
    }
    const bodyBytes: Uint8Array<ArrayBuffer> = new Uint8Array(slice.bytes);
    return new Response(bodyBytes, { status: slice.partial ? 206 : 200, headers });
  });
}
