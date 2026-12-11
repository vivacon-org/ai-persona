import type { Context, Hono } from "hono";
import { body } from "../server/routes/http";
import type { WatermarkService } from "./service";

/** Watermark removal routes: combined upload/URL queue, thumbnails, reorder/remove, Antigravity auth/models, and range-aware previews. */
export function watermarkRoutes(app: Hono, watermark: WatermarkService) {
  app.get("/api/watermark/account", async (ctx) => {
    const refresh = ctx.req.query("refresh") === "1";
    return ctx.json(await watermark.accountStatus(refresh));
  });

  app.post("/api/watermark/mode", async (ctx) => {
    const b = await body<{ mode?: string }>(ctx);
    return ctx.json(await watermark.setAuthMode(String(b.mode ?? "")));
  });

  app.post("/api/watermark/auth", async (ctx) => {
    const b = await body<{ action?: string; code?: string }>(ctx);
    return ctx.json(await watermark.changeAuth(String(b.action ?? ""), b.code));
  });

  app.get("/api/watermark/status", async (ctx) => {
    const itemId = ctx.req.query("item") || undefined;
    const rawOffset = ctx.req.query("logOffset") ?? "0";
    if (!/^\d{1,12}$/.test(rawOffset)) return ctx.json({ error: "Invalid logOffset" }, 400);
    return ctx.json(await watermark.status(itemId, Number(rawOffset)));
  });

  app.post("/api/watermark/upload", async (ctx) => {
    const ct = ctx.req.header("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await ctx.req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return ctx.json({ error: "Select a video or image file." }, 400);
      const bytes = new Uint8Array(await file.arrayBuffer());
      return ctx.json(await watermark.uploadFile(file.name, bytes));
    }
    const rawName = ctx.req.header("x-file-name") ?? "";
    let filename = "";
    try {
      filename = decodeURIComponent(rawName);
    } catch {
      filename = rawName;
    }
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    return ctx.json(await watermark.uploadFile(filename, bytes));
  });

  app.post("/api/watermark/url", async (ctx) => {
    const b = await body<{ url?: string }>(ctx);
    return ctx.json(await watermark.fetchFromUrl(String(b.url ?? "")));
  });

  app.delete("/api/watermark/items/:itemId", async (ctx) => {
    await watermark.removeItem(ctx.req.param("itemId"));
    return ctx.json({ removed: true });
  });

  app.post("/api/watermark/reorder", async (ctx) => {
    const b = await body<{ ids?: string[] }>(ctx);
    return ctx.json(await watermark.reorderItems(Array.isArray(b.ids) ? b.ids : []));
  });

  app.get("/api/watermark/items/:itemId/thumb", async (ctx) => {
    const thumb = await watermark.readThumb(ctx.req.param("itemId"));
    if (!thumb) return ctx.json({ error: "Thumbnail unavailable" }, 404);
    const bytes = new Uint8Array(thumb.bytes);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": thumb.mime,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
      },
    });
  });

  const start = async (ctx: Context, itemId?: string) => {
    const b = await body<{ model?: string; effort?: string | null; minutes?: number | null }>(ctx);
    return ctx.json(await watermark.start({
      model: String(b.model ?? ""),
      effort: b.effort ?? null,
      minutes: b.minutes === undefined ? 15 : b.minutes,
    }, itemId));
  };
  app.post("/api/watermark/start", (ctx) => start(ctx));
  app.post("/api/watermark/items/:itemId/retry", (ctx) => start(ctx, ctx.req.param("itemId")));

  app.post("/api/watermark/stop", async (ctx) => ctx.json(await watermark.stop()));
  app.post("/api/watermark/items/:itemId/stop", async (ctx) => ctx.json(await watermark.stop(ctx.req.param("itemId"))));

  app.get("/api/watermark/media/:itemId/:which", async (ctx) => {
    const which = ctx.req.param("which");
    if (which !== "before" && which !== "after") return ctx.json({ error: "Not found" }, 404);
    const slice = await watermark.readMedia(ctx.req.param("itemId"), which, ctx.req.header("range"));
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
      const safe = slice.name.replace(/["\\\r\n]/g, "_");
      headers["Content-Disposition"] = `attachment; filename="${safe}"`;
    }
    const bodyBytes = new Uint8Array(slice.bytes);
    return new Response(bodyBytes, { status: slice.partial ? 206 : 200, headers });
  });
}
