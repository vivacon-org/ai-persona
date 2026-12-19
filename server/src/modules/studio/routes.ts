import type { Hono } from "hono";
import type { PostsService } from "../publishing";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, contentTypeOf } from "../shared/domain/valueobject/media-item";
import { DomainError } from "../shared/domain/valueobject/domain-error";
import { body } from "../shared/infra/config/http";
import type { FlowResult } from "./domain/entity/flow-result";
import type { CandidatesService } from "./domain/service/candidates";
import { ResultStatus } from "./domain/valueobject/result-status";

type CandidateView = Awaited<ReturnType<CandidatesService["list"]>>[number];

export type StudioRoutesDeps = {
  candidatesService: CandidatesService;
  postsService: PostsService;
};

export async function computeCounts(container: { candidatesService: CandidatesService; postsService: PostsService }) {
  const [candidates, results, publications]: [
    CandidateView[],
    FlowResult[],
    Awaited<ReturnType<PostsService["list"]>>,
  ] = await Promise.all([
    container.candidatesService.list(),
    container.candidatesService.listResults(),
    container.postsService.list(),
  ]);
  const hasResults: Set<string> = new Set(
    results.map((result) => result.candidateId).filter((id): id is string => Boolean(id)),
  );
  const hasGood: Set<string> = new Set(
    results
      .filter((result) => result.status === "good")
      .map((result) => result.candidateId)
      .filter((id): id is string => Boolean(id)),
  );
  const used: Set<string> = new Set(
    publications
      .filter((publication) => publication.status !== "draft" && publication.status !== "failed")
      .flatMap((publication) => publication.resultIds),
  );
  const inDraft: Set<string> = new Set(
    publications
      .filter((publication) => publication.status === "draft" || publication.status === "failed")
      .flatMap((publication) => publication.resultIds),
  );
  const inPost: Set<string> = new Set([...used, ...inDraft]);
  let needPrompt: number = 0,
    needImages: number = 0,
    toReview: number = 0;
  for (const candidate of candidates) {
    if (candidate.results.some((result) => inPost.has(result.id))) continue;
    if (!candidate.ideas.some(Boolean)) needPrompt++;
    else if (!hasResults.has(candidate.id)) needImages++;
    else if (!hasGood.has(candidate.id)) toReview++;
  }
  return {
    needPrompt,
    needImages,
    toReview,
    ready: results.filter((result) => result.status === "good" && !inPost.has(result.id)).length,
    drafts: publications.filter((publication) => publication.status === "draft").length,
    failed: publications.filter((publication) => publication.status === "failed").length,
    scheduled: publications.filter((publication) => publication.status === "scheduled").length,
  };
}

/** Studio: post ideas, prompts, Flow image uploads and review, and the media files. */
export function studioRoutes(app: Hono, container: StudioRoutesDeps) {
  // Candidates and Flow results
  app.get("/api/candidates", async (ctx) => ctx.json(await container.candidatesService.list()));
  app.get("/api/studio", async (ctx) => {
    const [candidates, publications]: [CandidateView[], Awaited<ReturnType<PostsService["list"]>>] = await Promise.all([
      container.candidatesService.list(),
      container.postsService.list(),
    ]);
    return ctx.json({ candidates, publications });
  });
  app.get("/api/counts", async (ctx) => ctx.json(await computeCounts(container)));
  app.post("/api/candidates/:id/frames", async (ctx) => {
    const type: string = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const ext: string | undefined = UPLOAD_TYPES[type];
    if (!ext || ext === "mp4" || ext === "mov") throw new DomainError("Send a JPEG, PNG or WEBP frame");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES)
      return ctx.json({ error: "The frame is over 25 MB" }, 413);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.length) throw new DomainError("No frame in the upload");
    const mediaIndex: number = Number(ctx.req.query("mediaIndex") ?? 0);
    const frame: number = Number(ctx.req.query("frame") ?? 0);
    return ctx.json(await container.candidatesService.addFrame(ctx.req.param("id"), mediaIndex, frame, bytes));
  });
  app.post("/api/candidates/:id/prompt", async (ctx) => {
    const payload: { note?: string; frameCount?: number; durationSec?: number } = await body<{
      note?: string;
      frameCount?: number;
      durationSec?: number;
    }>(ctx);
    return ctx.json(
      await container.candidatesService.writePrompt(ctx.req.param("id"), payload.note ?? "", {
        ...(payload.frameCount !== undefined ? { frameCount: payload.frameCount } : {}),
        ...(payload.durationSec !== undefined ? { durationSec: payload.durationSec } : {}),
      }),
    );
  });
  app.patch("/api/candidates/:id", async (ctx) =>
    ctx.json(
      await container.candidatesService.update(
        ctx.req.param("id"),
        await body<{ mediaIndex?: number; prompt?: string }>(ctx),
      ),
    ),
  );
  app.post("/api/candidates/:id/discard", async (ctx) => {
    await container.candidatesService.discard(ctx.req.param("id"));
    return ctx.json({ ok: true });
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
