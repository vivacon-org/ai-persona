import type { Hono } from "hono";
import type { Container } from "../build";
import { DomainError } from "../../domain/model";
import { body } from "./http";

/** Studio: post ideas, prompts, Flow image uploads and review, and the media files. */
export function studioRoutes(app: Hono, c: Container) {
  // Candidates and Flow results
  app.get("/api/candidates", async (ctx) => ctx.json(await c.candidates.list()));
  app.post("/api/candidates/:id/prompt", async (ctx) => {
    const b = await body<{ note?: string }>(ctx);
    return ctx.json(await c.candidates.writePrompt(ctx.req.param("id"), b.note ?? ""));
  });
  app.patch("/api/candidates/:id", async (ctx) => ctx.json(await c.candidates.update(ctx.req.param("id"), await body(ctx))));
  app.post("/api/candidates/:id/discard", async (ctx) => {
    await c.candidates.discard(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });
  app.post("/api/candidates/:id/results", async (ctx) => {
    const form = await ctx.req.formData();
    const saved = [];
    for (const f of form.getAll("files")) {
      if (typeof f === "string") continue;
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      // The browser converts to JPEG and measures the size; "w:h" per file, in the same order.
      const size: number[] = String(form.getAll("sizes")[saved.length] ?? "").split("x").map(Number);
      const [w, h] = size;
      saved.push(await c.candidates.addResult(ctx.req.param("id"), new Uint8Array(await f.arrayBuffer()), ext,
        w > 0 && h > 0 ? { width: w, height: h } : {}));
    }
    if (!saved.length) throw new DomainError("No image in the upload");
    return ctx.json(saved);
  });
  app.get("/api/results", async (ctx) => ctx.json(await c.candidates.listResults()));
  app.post("/api/results/:id/:status{good|discarded|pending}", async (ctx) => {
    await c.candidates.setResult(ctx.req.param("id"), ctx.req.param("status") as "good" | "discarded" | "pending");
    return ctx.json({ ok: true });
  });

  // Media files (Mac: folder, Cloudflare: R2). Keys are unique and never change, so browsers keep them for a year.
  app.get("/media/*", async (ctx) => {
    const key = decodeURIComponent(ctx.req.path.slice("/media/".length));
    try {
      const bytes = await c.files.read(key);
      const type = key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg";
      return new Response(bytes as unknown as BodyInit, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=31536000, immutable" } });
    } catch {
      return ctx.notFound();
    }
  });
}
