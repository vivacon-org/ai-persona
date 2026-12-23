import type { Context, Hono, TypedResponse } from "hono";
import { body } from "@/modules/shared/infra/http/request-body";
import type { CandidatesService, FlowResult } from "@/modules/studio";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { StartWatermarkOptions, WatermarkService } from "./domain/service";
import type { WatermarkMode, WatermarkMediaSlice, WatermarkItemView, WatermarkStatusView } from "./domain/types";
import type { CustomWatermarkScript } from "./domain/custom-scripts";
import type { FormDataEntryValue } from "undici-types";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Watermark removal routes: upload queue, thumbnails, reorder/remove, Gemini models, and range-aware previews. */
export function watermarkRoutes(
  app: Hono,
  watermarkService: WatermarkService,
  mode: WatermarkMode = "general",
  studio?: CandidatesService,
): void {
  const base: "/api/watermark/custom" | "/api/watermark" =
    mode === "custom" ? "/api/watermark/custom" : "/api/watermark";
  if (studio) {
    app.post(`${base}/studio/:resultId/start`, async (ctx) => {
      const options: StartWatermarkOptions & { file: string } = await body<StartWatermarkOptions & { file: string }>(
        ctx,
      );
      const result: FlowResult = await studio.studioResult(ctx.req.param("resultId"), options.file);
      const item: WatermarkItemView = await watermarkService.uploadFile(
        result.file,
        await studio.readMedia(result.file),
      );
      try {
        await watermarkService.start(options, item.id, true);
      } catch (error) {
        await watermarkService.removeItem(item.id);
        throw error;
      }
      return ctx.json({ itemId: item.id });
    });

    app.post(`${base}/studio/:resultId/accept/:itemId`, async (ctx) => {
      const { file }: { file: string } = await body<{ file: string }>(ctx);
      const result: FlowResult = await studio.studioResult(ctx.req.param("resultId"), file);
      const itemId: string = ctx.req.param("itemId");
      const status: WatermarkStatusView = await watermarkService.status(itemId);
      const item: WatermarkItemView | undefined = status.items.find((entry) => entry.id === itemId);
      if (item?.status !== "completed" || !item.result || item.media.name !== result.file.split("/").pop())
        throw new DomainError("No completed output for this result.", "conflict");
      const before: WatermarkMediaSlice | null = await watermarkService.readMedia(itemId, "before");
      const source: Uint8Array = await studio.readMedia(result.file);
      if (
        !before ||
        before.bytes.length !== source.length ||
        !source.every((byte, index) => byte === before.bytes[index])
      )
        throw new DomainError("The original media no longer matches.", "conflict");
      const output: WatermarkMediaSlice | null = await watermarkService.readMedia(itemId, "after");
      if (!output) throw new DomainError("Clean output unavailable.", "not_found");
      await studio.replaceResultMedia(result.id, result.file, output.bytes, output.mime);
      return ctx.json({ ok: true });
    });
  }
  if (mode === "general") {
    app.get("/api/watermark/engine", async (ctx) => ctx.json(await watermarkService.engineStatus()));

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

  app.get(`${base}/history`, async (ctx) => ctx.json(await watermarkService.history(ctx.req.query("after") || null)));
  app.get(`${base}/history/:attemptId/logs`, async (ctx) =>
    ctx.json({ logs: await watermarkService.attemptLogs(ctx.req.param("attemptId")) }),
  );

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
    const payload: { model?: string; scriptId?: string; scriptVersion?: number } = await body<{
      model?: string;
      scriptId?: string;
      scriptVersion?: number;
    }>(ctx);
    return ctx.json(
      await watermarkService.start(
        {
          ...(payload.model !== undefined ? { model: payload.model } : {}),
          ...(payload.scriptId !== undefined ? { scriptId: payload.scriptId } : {}),
          ...(payload.scriptVersion !== undefined ? { scriptVersion: payload.scriptVersion } : {}),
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
