import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Candidate, FlowResult } from "../src/domain/model";
import { LocalMediaStore } from "../src/infra/files";
import { SqliteCandidateRepo } from "../src/infra/sqlite";
import { makeApp } from "../src/server/app";
import { makeContainer } from "../src/server/container";
import { testConfig } from "./helpers";

// Flow image upload: raw bytes, one image per request (little CPU on Cloudflare), and the old form upload still accepted.
describe("upload Flow images", () => {
  let app: ReturnType<typeof makeApp>;
  let cont: Awaited<ReturnType<typeof makeContainer>>;
  let cookie = "";
  const send = (path: string, init: RequestInit) => app.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  beforeAll(async () => {
    cont = await makeContainer(testConfig(mkdtempSync(join(tmpdir(), "aip-up-"))), ":memory:");
    app = makeApp(cont);
    await cont.auth.setAccount("owner@example.com", "correct horse");
    const res = await app.request("/api/auth/login", {
      method: "POST", body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }), headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0];
    await new SqliteCandidateRepo(cont.db).save({
      id: "idea", postId: "p", mediaIndex: 0, media: [], ideas: [], status: "done", error: null, createdAt: Date.now(),
    } as unknown as Candidate);
  });

  it("raw bytes: stored as sent, with the size the browser measured", async () => {
    const res = await send("/api/candidates/idea/results?w=1080&h=1350", { method: "POST", body: jpeg, headers: { "Content-Type": "image/jpeg" } });
    expect(res.status).toBe(200);
    const r = (await res.json()) as FlowResult;
    expect(r).toMatchObject({ candidateId: "idea", width: 1080, height: 1350, bytes: jpeg.length, status: "pending" });
    expect(r.file).toBe(`results/${r.id}.jpg`);
    expect([...(await cont.files.read(r.file))]).toEqual([...jpeg]);
  });

  it("raw bytes: png and webp keep their type; other types, empty bodies and unknown ideas are refused", async () => {
    const png = (await (await send("/api/candidates/idea/results", { method: "POST", body: jpeg, headers: { "Content-Type": "image/png" } })).json()) as FlowResult;
    expect(png.file).toMatch(/\.png$/);
    expect(png.width).toBeNull(); // no ?w=&h=: size unknown
    expect((await send("/api/candidates/idea/results", { method: "POST", body: jpeg, headers: { "Content-Type": "image/gif" } })).status).toBe(400);
    expect((await send("/api/candidates/idea/results", { method: "POST", body: new Uint8Array(), headers: { "Content-Type": "image/jpeg" } })).status).toBe(400);
    expect((await send("/api/candidates/nope/results", { method: "POST", body: jpeg, headers: { "Content-Type": "image/jpeg" } })).status).toBe(404);
  });

  it("the old form upload (several files in one request) still works", async () => {
    const form = new FormData();
    form.append("files", new File([jpeg], "a.jpg", { type: "image/jpeg" }));
    form.append("sizes", "1080x1350");
    form.append("files", new File([jpeg], "b.jpg", { type: "image/jpeg" }));
    form.append("sizes", "1080x1080");
    const res = await send("/api/candidates/idea/results", { method: "POST", body: form });
    expect(res.status).toBe(200);
    expect(((await res.json()) as FlowResult[]).map((r) => [r.width, r.height])).toEqual([[1080, 1350], [1080, 1080]]);
  });

  it("needs a login", async () => {
    expect((await app.request("/api/candidates/idea/results", { method: "POST", body: jpeg, headers: { "Content-Type": "image/jpeg" } })).status).toBe(401);
  });
});

describe("local media folder", () => {
  it("stores keys inside the folder on any OS (/ or \\ paths) and refuses keys that leave it", async () => {
    const store = new LocalMediaStore(mkdtempSync(join(tmpdir(), "aip-media-")));
    await store.put("results/a.jpg", new Uint8Array([7]));
    expect([...(await store.read("results/a.jpg"))]).toEqual([7]);
    for (const bad of ["../.env", "results/../../.env", "", "."]) expect(() => store.path(bad)).toThrow("Bad file key");
  });
});
