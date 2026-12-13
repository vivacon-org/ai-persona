import type { Hono } from "hono";
import { MAX_PATCH_SIDE, repairImagePatch } from "../../watermark/image-repair";

export function imageRepairRoutes(app: Hono) {
  app.post("/api/watermark/repair", async (ctx) => {
    const width = Number(ctx.req.query("width"));
    const height = Number(ctx.req.query("height"));
    if (![width, height].every((side) => Number.isInteger(side) && side >= 3 && side <= MAX_PATCH_SIDE)) {
      return ctx.json({ error: `Patch dimensions must be between 3 and ${MAX_PATCH_SIDE} pixels, including the border.` }, 400);
    }

    const expectedBytes = width * height * 4;
    const reader = ctx.req.raw.body?.getReader();
    if (!reader) return ctx.json({ error: "Send an RGBA pixel patch." }, 400);
    const pixels = new Uint8Array(expectedBytes);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > expectedBytes) {
          await reader.cancel();
          return ctx.json({ error: "Pixel patch exceeds the declared dimensions." }, 413);
        }
        pixels.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    if (offset !== expectedBytes) return ctx.json({ error: "Pixel patch does not match the declared dimensions." }, 400);

    repairImagePatch(pixels, width, height);
    return new Response(pixels, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  });
}
