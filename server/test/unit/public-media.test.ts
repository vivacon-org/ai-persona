import { Hono } from "hono";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { publicMediaKey, servePublicMedia } from "@/modules/shared/infra/http/public-media";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { mountPublicMedia } from "@/node/public-media-route";

const TRAVERSALS: string[] = [
  "/pub/results/..%2Fframes/x.jpg",
  "/pub/results/..%2ffframes/x.jpg",
  "/pub/results/%2E%2E%2Fframes/x.jpg",
  "/pub/results/..%5Cframes%5Cx.jpg",
  "/pub/results/..%5cframes/x.jpg",
  "/pub/results/..%252Fframes/x.jpg", // double-encoded: decoded once to "..%2F", never decoded again
  "/pub/results/%252E%252E%252Fframes/x.jpg",
  "/pub/results/.%2Fa.jpg",
  "/pub/results//a.jpg",
  "/pub/results/",
  "/pub/frames/x.jpg",
  "/pub/%72esults/..%2Fframes/x.jpg",
  "/pub/results/a.jpg%00",
  "/pub/results/%E0%A4%A", // malformed escape
];

describe("publicMediaKey", () => {
  it("accepts plain keys under results/", () => {
    expect(publicMediaKey("/pub/results/a.jpg")).toBe("results/a.jpg");
    expect(publicMediaKey("/pub/results/2026/b%20c.mp4")).toBe("results/2026/b c.mp4");
  });

  it.each(TRAVERSALS)("refuses %s", (pathname) => {
    expect(publicMediaKey(pathname)).toBeNull();
  });
});

describe("servePublicMedia on the local media folder (Node)", () => {
  let dir: string = "";
  let store: MediaStore;
  let app: Hono;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "pub-media-"));
    mkdirSync(join(dir, "results"));
    mkdirSync(join(dir, "frames"));
    writeFileSync(join(dir, "results", "a.jpg"), new Uint8Array([1, 2, 3, 4]));
    writeFileSync(join(dir, "frames", "x.jpg"), new Uint8Array([9, 9]));
    store = new LocalMediaStore(dir);
    app = new Hono();
    mountPublicMedia(app, store);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("serves a result with type, cache and length headers", async () => {
    const res: Response = await app.request("/pub/results/a.jpg");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3, 4]);
  });

  it("supports HEAD and byte ranges", async () => {
    const head: Response = await app.request("/pub/results/a.jpg", { method: "HEAD" });
    expect(head.headers.get("content-length")).toBe("4");
    expect(await head.text()).toBe("");
    const range: Response = await app.request("/pub/results/a.jpg", { headers: { Range: "bytes=1-2" } });
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe("bytes 1-2/4");
    expect([...new Uint8Array(await range.arrayBuffer())]).toEqual([2, 3]);
    const suffix: Response = await app.request("/pub/results/a.jpg", { headers: { Range: "bytes=-1" } });
    expect([...new Uint8Array(await suffix.arrayBuffer())]).toEqual([4]);
    const bad: Response = await app.request("/pub/results/a.jpg", { headers: { Range: "bytes=9-" } });
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe("bytes */4");
  });

  it("returns 404 for a missing result", async () => {
    expect((await app.request("/pub/results/missing.jpg")).status).toBe(404);
  });

  it.each(TRAVERSALS.filter((pathname) => pathname.startsWith("/pub/results/")))(
    "never serves another media folder for %s",
    async (pathname) => {
      const res: Response = await app.request(pathname);
      expect(res.status).toBe(404);
      expect((await res.arrayBuffer()).byteLength).toBe(0);
    },
  );

  it("never reads the store for a refused key", async () => {
    const reads: string[] = [];
    const spy: MediaStore = {
      put: async (key) => key,
      read: async (key) => {
        reads.push(key);
        return new Uint8Array([9]);
      },
      fetchRemote: async () => new Uint8Array(),
      publicUrl: () => null,
      remove: async () => {},
    };
    for (const pathname of TRAVERSALS) {
      const res: Response = await servePublicMedia(new Request("https://app.test" + pathname), pathname, spy);
      expect(res.status).toBe(404);
    }
    expect(reads).toEqual([]);
  });

  it("answers 405 to other methods", async () => {
    const res: Response = await servePublicMedia(
      new Request("https://app.test/pub/results/a.jpg", { method: "POST" }),
      "/pub/results/a.jpg",
      store,
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
