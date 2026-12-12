import { repairImagePatch } from "./repair";

interface WatermarkBindings {
  WATERMARK_TOKEN?: string;
  WATERMARK_REPAIR: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

const MAX_PATCH_SIDE = 512;

export class WatermarkRepair {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const width = Number(url.searchParams.get("width"));
    const height = Number(url.searchParams.get("height"));
    if (![width, height].every((dimension) => Number.isInteger(dimension) && dimension >= 3 && dimension <= MAX_PATCH_SIDE)) {
      return Response.json({ error: "Patch dimensions must be between 3 and 512 pixels, including the border." }, { status: 400 });
    }
    const expectedBytes = width * height * 4;
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ error: "Send an RGBA pixel patch." }, { status: 400 });
    const pixels = new Uint8Array(expectedBytes);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > expectedBytes) {
          await reader.cancel();
          return Response.json({ error: "Pixel patch exceeds the declared dimensions." }, { status: 413 });
        }
        pixels.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    if (offset !== expectedBytes) return Response.json({ error: "Pixel patch does not match the declared dimensions." }, { status: 400 });
    repairImagePatch(pixels, width, height);
    return new Response(pixels, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  }
}

export default {
  async fetch(request: Request, bindings: WatermarkBindings): Promise<Response> {
    if (new URL(request.url).pathname !== "/api/repair" || request.method !== "POST") return new Response(null, { status: 404 });
    if (!bindings.WATERMARK_TOKEN || request.headers.get("Authorization") !== `Bearer ${bindings.WATERMARK_TOKEN}`) {
      return Response.json({ error: "A valid watermark access token is required." }, { status: 401 });
    }
    const repairObject = bindings.WATERMARK_REPAIR.get(bindings.WATERMARK_REPAIR.idFromName("image-repair"));
    return repairObject.fetch(request);
  },
};
