import { mkdtempSync } from "node:fs";
import { testContainer, testPlatform } from "../support/test-platform";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/modules/shared/domain/valueobject/media-item";
import type { Candidate, FlowResult } from "@/modules/studio";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { CandidateRepoImpl } from "@/modules/studio";
import { makeApp } from "@/app/app";
import { type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { testConfig } from "../support/helpers";

// Flow image upload: raw bytes, one image per request (little CPU on Cloudflare), and the old form upload still accepted.
describe("upload Flow images", () => {
  let app: ReturnType<typeof makeApp>;
  let cont: Container;
  let rt: Runtime;
  let cookie: string = "";
  const send: (path: string, init: RequestInit) => Response | Promise<Response> = (path: string, init: RequestInit) =>
    app.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } });
  const jpeg: Uint8Array<ArrayBuffer> = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  beforeAll(async () => {
    const config: ReturnType<typeof testConfig> = testConfig(mkdtempSync(join(tmpdir(), "aip-up-")));
    rt = await localRuntime(config, ":memory:");
    cont = testContainer(config, rt);
    await cont.tuningService.load();
    app = makeApp(testPlatform(cont));
    await testPlatform(cont).accountService.setOwnerAccount("owner@example.com", "correct horse");
    const res: Response = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
    await new CandidateRepoImpl(rt.database, "owner").save({
      id: "idea",
      postId: "p",
      mediaIndex: 0,
      media: [],
      ideas: [],
      status: "done",
      error: null,
      createdAt: Date.now(),
    } as object as Candidate);
  });

  it("raw bytes: stored as sent, with the size the browser measured", async () => {
    const res: Response = await send("/api/candidates/idea/results?w=1080&h=1350", {
      method: "POST",
      body: jpeg,
      headers: { "Content-Type": "image/jpeg" },
    });
    expect(res.status).toBe(200);
    const r: FlowResult = (await res.json()) as FlowResult;
    expect(r).toMatchObject({ candidateId: "idea", width: 1080, height: 1350, bytes: jpeg.length, status: "pending" });
    expect(r.file).toBe(`results/${r.id}.jpg`);
    expect([...(await rt.media.read(r.file))]).toEqual([...jpeg]);
  });

  it("raw bytes: png and webp keep their type; other types, empty bodies and unknown ideas are refused", async () => {
    const png: FlowResult = (await (
      await send("/api/candidates/idea/results", {
        method: "POST",
        body: jpeg,
        headers: { "Content-Type": "image/png" },
      })
    ).json()) as FlowResult;
    expect(png.file).toMatch(/\.png$/);
    expect(png.width).toBeNull(); // no ?w=&h=: size unknown
    expect(
      (
        await send("/api/candidates/idea/results", {
          method: "POST",
          body: jpeg,
          headers: { "Content-Type": "image/gif" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send("/api/candidates/idea/results", {
          method: "POST",
          body: new Uint8Array(),
          headers: { "Content-Type": "image/jpeg" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send("/api/candidates/nope/results", {
          method: "POST",
          body: jpeg,
          headers: { "Content-Type": "image/jpeg" },
        })
      ).status,
    ).toBe(404);
  });

  it("the old form upload (several files in one request) still works", async () => {
    const form: FormData = new FormData();
    form.append("files", new File([jpeg], "a.jpg", { type: "image/jpeg" }));
    form.append("sizes", "1080x1350");
    form.append("files", new File([jpeg], "b.jpg", { type: "image/jpeg" }));
    form.append("sizes", "1080x1080");
    const res: Response = await send("/api/candidates/idea/results", { method: "POST", body: form });
    expect(res.status).toBe(200);
    expect(((await res.json()) as FlowResult[]).map((r) => [r.width, r.height])).toEqual([
      [1080, 1350],
      [1080, 1080],
    ]);
  });

  it("needs a login", async () => {
    expect(
      (
        await app.request("/api/candidates/idea/results", {
          method: "POST",
          body: jpeg,
          headers: { "Content-Type": "image/jpeg" },
        })
      ).status,
    ).toBe(401);
  });
});

describe("local media folder", () => {
  it("stores keys inside the folder on any OS (/ or \\ paths) and refuses keys that leave it", async () => {
    const store: LocalMediaStore = new LocalMediaStore(mkdtempSync(join(tmpdir(), "aip-media-")));
    await store.put("results/a.jpg", new Uint8Array([7]));
    expect([...(await store.read("results/a.jpg"))]).toEqual([7]);
    for (const bad of ["../.env", "results/../../.env", "", "."]) expect(() => store.path(bad)).toThrow("Bad file key");
  });
});

describe("upload Flow videos (25 MB at most)", () => {
  let app: ReturnType<typeof makeApp>;
  let cont: Container;
  let rt: Runtime;
  let cookie: string = "";
  const send: (path: string, init: RequestInit) => Response | Promise<Response> = (path: string, init: RequestInit) =>
    app.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } });
  const mp4: Uint8Array<ArrayBuffer> = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]); // "ftyp" box start

  beforeAll(async () => {
    const config: ReturnType<typeof testConfig> = testConfig(mkdtempSync(join(tmpdir(), "aip-vid-")));
    rt = await localRuntime(config, ":memory:");
    cont = testContainer(config, rt);
    await cont.tuningService.load();
    app = makeApp(testPlatform(cont));
    await testPlatform(cont).accountService.setOwnerAccount("owner@example.com", "correct horse");
    const res: Response = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
    await new CandidateRepoImpl(rt.database, "owner").save({
      id: "reel",
      postId: "p",
      mediaIndex: 0,
      media: [],
      ideas: [],
      status: "done",
      error: null,
      createdAt: Date.now(),
    } as object as Candidate);
  });

  it("MP4 and MOV are stored as videos with their size, and served back as video", async () => {
    const r: FlowResult = (await (
      await send("/api/candidates/reel/results?w=1080&h=1920", {
        method: "POST",
        body: mp4,
        headers: { "Content-Type": "video/mp4" },
      })
    ).json()) as FlowResult;
    expect(r).toMatchObject({ width: 1080, height: 1920, bytes: mp4.length });
    expect(r.file).toBe(`results/${r.id}.mp4`);
    const served: Response = await send("/media/" + r.file, { method: "GET" });
    expect(served.headers.get("content-type")).toBe("video/mp4");
    expect([...new Uint8Array(await served.arrayBuffer())]).toEqual([...mp4]);
    const mov: FlowResult = (await (
      await send("/api/candidates/reel/results", {
        method: "POST",
        body: mp4,
        headers: { "Content-Type": "video/quicktime" },
      })
    ).json()) as FlowResult;
    expect(mov.file).toMatch(/\.mov$/);
  });

  it("other video types are refused", async () => {
    const res: Response = await send("/api/candidates/reel/results", {
      method: "POST",
      body: mp4,
      headers: { "Content-Type": "video/webm" },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("MP4 or MOV");
  });

  it("over 25 MB is refused before the body is read; exactly 25 MB is accepted", async () => {
    const big: Response = await send("/api/candidates/reel/results", {
      method: "POST",
      body: new Uint8Array(MAX_UPLOAD_BYTES + 1),
      headers: { "Content-Type": "video/mp4", "Content-Length": String(MAX_UPLOAD_BYTES + 1) }, // as a browser sends
    });
    expect(big.status).toBe(413);
    const before: number = (await cont.candidatesService.listResults()).length;
    const max: Response = await send("/api/candidates/reel/results", {
      method: "POST",
      body: new Uint8Array(MAX_UPLOAD_BYTES),
      headers: { "Content-Type": "video/mp4" },
    });
    expect(max.status).toBe(200);
    expect((await cont.candidatesService.listResults()).length).toBe(before + 1);
  });

  it("the service refuses over 25 MB too (a request without a length header, or the old form upload)", async () => {
    await expect(cont.candidatesService.addResult("reel", new Uint8Array(MAX_UPLOAD_BYTES + 1), "mp4")).rejects.toThrow(
      "25 MB at most",
    );
    await expect(cont.candidatesService.addResult("reel", mp4, "avi")).rejects.toThrow("MP4 or MOV");
  });

  it("uploads raw-byte video frames for a Reel and rejects non-image frame types", async () => {
    await new CandidateRepoImpl(rt.database, "owner").save({
      id: "reel-frames",
      postId: "p-reel",
      mediaIndex: 0,
      media: [{ type: "VIDEO", url: "https://cdn.example/reel.mp4", thumbnailUrl: "https://cdn.example/cover.jpg" }],
      ideas: [],
      status: "new",
      error: null,
      createdAt: Date.now(),
    } as object as Candidate);

    const jpg: Uint8Array<ArrayBuffer> = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const up: Response = await send("/api/candidates/reel-frames/frames?mediaIndex=0&frame=0", {
      method: "POST",
      body: jpg,
      headers: { "Content-Type": "image/jpeg" },
    });
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({ key: "frames/reel-frames/0/0.jpg" });
    expect([...(await rt.media.read("frames/reel-frames/0/0.jpg"))]).toEqual([...jpg]);

    const bad: Response = await send("/api/candidates/reel-frames/frames?mediaIndex=0&frame=0", {
      method: "POST",
      body: mp4,
      headers: { "Content-Type": "video/mp4" },
    });
    expect(bad.status).toBe(400);
  });

  it("uploads media directly for Posts without a Studio idea (status=good)", async () => {
    const res: Response = await send("/api/results/upload?w=800&h=1000", {
      method: "POST",
      body: mp4,
      headers: { "Content-Type": "video/mp4" },
    });
    expect(res.status).toBe(200);
    const saved: FlowResult = (await res.json()) as FlowResult;
    expect(saved).toMatchObject({ candidateId: null, mediaIndex: null, status: "good", width: 800, height: 1000 });
    expect(saved.file).toBe(`results/${saved.id}.mp4`);

    const bad: Response = await send("/api/results/upload", {
      method: "POST",
      body: mp4,
      headers: { "Content-Type": "video/webm" },
    });
    expect(bad.status).toBe(400);
  });
});
