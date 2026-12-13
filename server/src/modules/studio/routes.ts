import type { Hono } from "hono";
import type { Container } from "../../app/build";
import { DomainError } from "../shared/domain/valueobject/domain-error";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, contentTypeOf } from "../shared/domain/valueobject/media-item";
import { ResultStatus } from "./domain/valueobject/result-status";
import { body } from "../shared/infra/config/http";

export async function computeCounts(c: Container) {
  const [cands, results, pubs] = await Promise.all([
    c.candidatesService.list(),
    c.candidatesService.listResults(),
    c.postsService.list(),
  ]);
  const hasResults = new Set(results.map((r) => r.candidateId));
  const hasGood = new Set(results.filter((r) => r.status === "good").map((r) => r.candidateId));
  const used = new Set(pubs.filter((p) => p.status !== "draft" && p.status !== "failed").flatMap((p) => p.resultIds));
  const inDraft = new Set(pubs.filter((p) => p.status === "draft" || p.status === "failed").flatMap((p) => p.resultIds));
  const inPost = new Set([...used, ...inDraft]);
  let needPrompt = 0, needImages = 0, toReview = 0;
  for (const x of cands) {
    if (x.results.some((r) => inPost.has(r.id))) continue;
    if (!x.ideas.some(Boolean)) needPrompt++;
    else if (!hasResults.has(x.id)) needImages++;
    else if (!hasGood.has(x.id)) toReview++;
  }
  return {
    needPrompt,
    needImages,
    toReview,
    ready: results.filter((r) => r.status === "good" && !inPost.has(r.id)).length,
    drafts: pubs.filter((p) => p.status === "draft").length,
    failed: pubs.filter((p) => p.status === "failed").length,
    scheduled: pubs.filter((p) => p.status === "scheduled").length,
  };
}

/** Studio: post ideas, prompts, Flow image uploads and review, and the media files. */
export function studioRoutes(app: Hono, c: Container) {
  // Candidates and Flow results
  app.get("/api/candidates", async (ctx) => ctx.json(await c.candidatesService.list()));
  app.get("/api/studio", async (ctx) => {
    const [candidates, publications] = await Promise.all([c.candidatesService.list(), c.postsService.list()]);
    return ctx.json({ candidates, publications });
  });
  app.get("/api/counts", async (ctx) => ctx.json(await computeCounts(c)));
  app.post("/api/candidates/:id/frames", async (ctx) => {
    const type = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const ext = UPLOAD_TYPES[type];
    if (!ext || ext === "mp4" || ext === "mov") throw new DomainError("Send a JPEG, PNG or WEBP frame");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES) return ctx.json({ error: "The frame is over 25 MB" }, 413);
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No frame in the upload");
    const mediaIndex = Number(ctx.req.query("mediaIndex") ?? 0);
    const frame = Number(ctx.req.query("frame") ?? 0);
    return ctx.json(await c.candidatesService.addFrame(ctx.req.param("id"), mediaIndex, frame, bytes));
  });
  app.post("/api/candidates/:id/prompt", async (ctx) => {
    const b = await body<{ note?: string; frameCount?: number; durationSec?: number }>(ctx);
    return ctx.json(await c.candidatesService.writePrompt(ctx.req.param("id"), b.note ?? "", {
      ...(b.frameCount !== undefined ? { frameCount: b.frameCount } : {}),
      ...(b.durationSec !== undefined ? { durationSec: b.durationSec } : {}),
    }));
  });
  app.patch("/api/candidates/:id", async (ctx) => ctx.json(await c.candidatesService.update(ctx.req.param("id"), await body<{ mediaIndex?: number; prompt?: string }>(ctx))));
  app.post("/api/candidates/:id/discard", async (ctx) => {
    await c.candidatesService.discard(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });
  // One image or video per request, sent as raw bytes: Content-Type image/jpeg|png|webp or video/mp4|quicktime,
  // ?w=&h= measured by the browser. No form to parse, so the Worker spends almost no CPU whatever the size
  // (free plan: 10 ms per request). Over 25 MB is refused from the header, before the body is read.
  app.post("/api/candidates/:id/results", async (ctx, next) => {
    const type = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (type.startsWith("multipart/")) return next(); // the old form upload, for a page still open from before
    const ext = UPLOAD_TYPES[type];
    if (!ext) throw new DomainError("Send a JPEG, PNG or WEBP image, or an MP4 or MOV video");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES) return ctx.json({ error: "The file is over 25 MB" }, 413);
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No file in the upload");
    const [w = 0, h = 0] = [Number(ctx.req.query("w")), Number(ctx.req.query("h"))];
    return ctx.json(await c.candidatesService.addResult(ctx.req.param("id"), bytes, ext, w > 0 && h > 0 ? { width: w, height: h } : {}));
  });
  // Old form upload (several files in one multipart request). Kept so a page loaded before the change still works.
  app.post("/api/candidates/:id/results", async (ctx) => {
    const form = await ctx.req.formData();
    const saved = [];
    for (const f of form.getAll("files")) {
      if (typeof f === "string") continue;
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      // The browser converts to JPEG and measures the size; "w:h" per file, in the same order.
      const size: number[] = String(form.getAll("sizes")[saved.length] ?? "").split("x").map(Number);
      const [w = 0, h = 0] = size;
      saved.push(await c.candidatesService.addResult(ctx.req.param("id"), new Uint8Array(await f.arrayBuffer()), ext,
        w > 0 && h > 0 ? { width: w, height: h } : {}));
    }
    if (!saved.length) throw new DomainError("No image in the upload");
    return ctx.json(saved);
  });
  app.get("/api/results", async (ctx) => ctx.json(await c.candidatesService.listResults()));
  app.post(`/api/results/:id/:status{${Object.values(ResultStatus).join("|")}}`, async (ctx) => {
    await c.candidatesService.setResult(ctx.req.param("id"), ctx.req.param("status") as ResultStatus);
    return ctx.json({ ok: true });
  });
  app.delete("/api/results/:id", async (ctx) => {
    await c.candidatesService.removeResult(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  // Media files (Mac: folder, Cloudflare: R2). Keys are unique and never change, so browsers keep them for a year.
  app.get("/media/*", async (ctx) => {
    const key = decodeURIComponent(ctx.req.path.slice("/media/".length));
    try {
      const bytes = await c.files.read(key);
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": contentTypeOf(key), "Cache-Control": "private, max-age=31536000, immutable" } });
    } catch {
      return ctx.notFound();
    }
  });
}
