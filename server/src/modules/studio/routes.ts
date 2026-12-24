import type { Hono } from "hono";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, contentTypeOf } from "@/modules/shared/domain/valueobject/media-item";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { stripUndefined } from "@/modules/shared/domain/util/utils";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import {
  expectNullableString,
  expectOptionalNonNegInt,
  expectOptionalNumber,
  expectOptionalString,
  expectStringOrUndefined,
} from "@/modules/shared/infra/http/request-validators";
import type { FlowResult } from "./domain/entity/flow-result";
import type { CandidatesService } from "./domain/service/candidates";
import { isTextMode, type TextMode } from "./domain/valueobject/text-mode";
import { ResultStatus } from "./domain/valueobject/result-status";

function textModeOf(text: string | undefined): TextMode | undefined {
  if (text !== undefined && !isTextMode(text)) throw new DomainError("Unknown text choice");
  return text;
}

export type StudioRoutesDeps = {
  candidatesService: CandidatesService;
};

/** Studio: post ideas, prompts, Flow image uploads and review, and the media files. */
export function studioRoutes(app: Hono, container: StudioRoutesDeps): void {
  // Candidates and Flow results
  app.get("/api/candidates", async (ctx) => ctx.json(await container.candidatesService.list()));
  // A Reel's video added by the user, as raw bytes, for the next prompt only. Over 25 MB is refused from the header.
  app.post("/api/candidates/:id/reference-video", async (ctx) => {
    const type: string = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (type !== "video/mp4" && type !== "video/quicktime") throw new DomainError("Send an MP4 or MOV video");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES)
      return ctx.json({ error: "The video is over 25 MB" }, 413);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No video in the upload");
    return ctx.json(await container.candidatesService.addReferenceVideo(ctx.req.param("id"), bytes));
  });
  app.post("/api/candidates/:id/prompt", async (ctx) => {
    type PromptOptions = { videoKey?: string; videoUrl?: string; textMode?: TextMode; presetId?: string };
    const payload: { note: string; options: PromptOptions } = await parseBody(ctx, (data) => ({
      note: expectOptionalString(data, "note"),
      options: stripUndefined({
        videoKey: expectStringOrUndefined(data, "videoKey"),
        videoUrl: expectStringOrUndefined(data, "videoUrl")?.trim() || undefined,
        textMode: textModeOf(expectStringOrUndefined(data, "textMode")),
        presetId: expectNullableString(data, "presetId") ?? undefined,
      }) as PromptOptions,
    }));
    return ctx.json(await container.candidatesService.writePrompt(ctx.req.param("id"), payload.note, payload.options));
  });
  app.patch(
    "/api/candidates/:id",
    jsonBody(
      (data) =>
        stripUndefined({
          mediaIndex: expectOptionalNonNegInt(data, "mediaIndex"),
          prompt: expectStringOrUndefined(data, "prompt"),
        }) as { mediaIndex?: number; prompt?: string },
    ),
    async (ctx) => ctx.json(await container.candidatesService.update(ctx.req.param("id"), ctx.req.valid("json"))),
  );
  app.post("/api/candidates/:id/discard", async (ctx) => {
    await container.candidatesService.discard(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });
  // One image per request from the image model, with the persona's references, look and style preset (Persona tab).
  app.post("/api/candidates/:id/generate-image", async (ctx) => {
    type GeneratePayload = {
      prompt?: string;
      width?: number;
      height?: number;
      presetId?: string | null;
      direction?: string;
    };
    const payload: GeneratePayload = await parseBody(
      ctx,
      (data) =>
        stripUndefined({
          prompt: expectStringOrUndefined(data, "prompt"),
          width: expectOptionalNumber(data, "width"),
          height: expectOptionalNumber(data, "height"),
          // null: "no preset" was chosen; left out: use the preset the prompt was written with.
          presetId: expectNullableString(data, "presetId"),
          direction: expectStringOrUndefined(data, "direction"),
        }) as GeneratePayload,
    );
    return ctx.json(await container.candidatesService.generateImage(ctx.req.param("id"), payload));
  });
  // One image or video per request, sent as raw bytes: Content-Type image/jpeg|png|webp or video/mp4|quicktime,
  // ?w=&h= measured by the browser. No form to parse, so the Worker spends almost no CPU whatever the size
  // (free plan: 10 ms per request). Over 25 MB is refused from the header, before the body is read.
  app.post("/api/candidates/:id/results", async (ctx, next) => {
    const type: string = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (type.startsWith("multipart/")) return next(); // the old form upload, for a page still open from before
    const ext: string | undefined = UPLOAD_TYPES[type];
    if (!ext) throw new DomainError("Send a JPEG, PNG or WEBP image, or an MP4 or MOV video");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES)
      return ctx.json({ error: "The file is over 25 MB" }, 413);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No file in the upload");
    const [width = 0, height = 0]: [number, number] = [Number(ctx.req.query("w")), Number(ctx.req.query("h"))];
    return ctx.json(
      await container.candidatesService.addResult(
        ctx.req.param("id"),
        bytes,
        ext,
        width > 0 && height > 0 ? { width, height } : {},
      ),
    );
  });
  // Old form upload (several files in one multipart request). Kept so a page loaded before the change still works.
  app.post("/api/candidates/:id/results", async (ctx) => {
    const form: FormData = await ctx.req.formData();
    const saved: FlowResult[] = [];
    for (const fileEntry of form.getAll("files")) {
      if (typeof fileEntry === "string") continue;
      const ext: string = (fileEntry.name.split(".").pop() ?? "").toLowerCase();
      // The browser converts to JPEG and measures the size; "w:h" per file, in the same order.
      const size: number[] = String(form.getAll("sizes")[saved.length] ?? "")
        .split("x")
        .map(Number);
      const [width = 0, height = 0]: number[] = size;
      saved.push(
        await container.candidatesService.addResult(
          ctx.req.param("id"),
          new Uint8Array(await fileEntry.arrayBuffer()),
          ext,
          width > 0 && height > 0 ? { width, height } : {},
        ),
      );
    }
    if (!saved.length) throw new DomainError("No image in the upload");
    return ctx.json(saved);
  });
  app.post("/api/results/upload", async (ctx) => {
    const type: string = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const ext: string | undefined = UPLOAD_TYPES[type];
    if (!ext) throw new DomainError("Send a JPEG, PNG or WEBP image, or an MP4 or MOV video");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES)
      return ctx.json({ error: "The file is over 25 MB" }, 413);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No file in the upload");
    const [width = 0, height = 0]: [number, number] = [Number(ctx.req.query("w")), Number(ctx.req.query("h"))];
    return ctx.json(
      await container.candidatesService.addDirectResult(bytes, ext, width > 0 && height > 0 ? { width, height } : {}),
    );
  });
  app.get("/api/results", async (ctx) => ctx.json(await container.candidatesService.listResults()));
  app.post(`/api/results/:id/:status{${Object.values(ResultStatus).join("|")}}`, async (ctx) => {
    await container.candidatesService.setResult(ctx.req.param("id"), ctx.req.param("status") as ResultStatus);
    return ctx.json({ ok: true });
  });
  app.delete("/api/results/:id", async (ctx) => {
    await container.candidatesService.removeResult(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  // The video of a trend post that came with a cover only; the browser plays it from the network's own server.
  app.get("/api/trends/:id/video", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    return ctx.json({ url: await container.candidatesService.videoAddress(ctx.req.param("id")) });
  });

  // Media files (Mac: folder, Cloudflare: R2). Keys are unique and never change, so browsers keep them for a year.
  app.get("/media/*", async (ctx) => {
    const key: string = decodeURIComponent(ctx.req.path.slice("/media/".length));
    try {
      const bytes: Uint8Array<ArrayBufferLike> = await container.candidatesService.readMedia(key);
      return new Response(new Uint8Array(bytes), {
        headers: { "Content-Type": contentTypeOf(key), "Cache-Control": "private, max-age=31536000, immutable" },
      });
    } catch {
      return ctx.notFound();
    }
  });
}
