import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Miniflare } from "miniflare";
import { expect, it } from "vitest";

it("authenticates and repairs an RGBA patch in the separate Durable Object", async () => {
  const name = "ai-persona-watermark";
  const bundle = join(import.meta.dirname, "../.wrangler/watermark-test-build/index.js");
  const miniflare = new Miniflare({ workers: [{ config: {
    name,
    compatibilityDate: "2026-12-01",
    manifest: { mainModule: "index.js", modules: { "index.js": { type: "esm", contents: readFileSync(bundle, "utf8") } } },
    exports: { WatermarkRepair: { type: "durable-object", storage: "sqlite" } },
    env: {
      WATERMARK_TOKEN: { type: "text", value: "test-watermark-token" },
      WATERMARK_REPAIR: { type: "durable-object", worker: name, exportName: "WatermarkRepair" },
    },
  } }] });
  try {
    const endpoint = "https://watermark.test/api/repair?width=3&height=3";
    const pixels = new Uint8Array(36).fill(90);
    pixels.fill(255, 16, 20);
    expect((await miniflare.dispatchFetch(endpoint, { method: "POST", body: pixels })).status).toBe(401);
    const headers = { Authorization: "Bearer test-watermark-token" };
    const repaired = await miniflare.dispatchFetch(endpoint, { method: "POST", headers, body: pixels });
    expect(repaired.status).toBe(200);
    expect([...new Uint8Array(await repaired.arrayBuffer())]).toEqual(Array(36).fill(90));
    expect((await miniflare.dispatchFetch(endpoint, { method: "POST", headers, body: pixels.slice(0, 35) })).status).toBe(400);
    expect((await miniflare.dispatchFetch(endpoint, { method: "POST", headers, body: new Uint8Array(37) })).status).toBe(413);
  } finally {
    await miniflare.dispose();
  }
});
