import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bridgeApp } from "../src/bridge/app.ts";
import { JobQueue } from "../src/bridge/job-queue.ts";
import { KeyStore } from "../src/bridge/key-store.ts";
import type { OutputStore } from "../src/bridge/output-store.ts";
import type { BridgeStatus, JobView, WorkerJob } from "../src/protocol.ts";

class MemoryStore implements OutputStore {
  readonly files: Map<string, Uint8Array> = new Map();
  async save(id: string, bytes: Uint8Array): Promise<void> {
    this.files.set(id, bytes);
  }
  async read(id: string): Promise<Uint8Array> {
    return this.files.get(id) ?? new Uint8Array();
  }
  async remove(id: string): Promise<void> {
    this.files.delete(id);
  }
}

const VIDEO = { kind: "video", prompt: "she waves", files: [{ name: "a.png", mimeType: "image/png", data: "AQID" }] };

let folder: string;
let now: number;
let keys: { caller: string; other: string; extension: string };
let store: KeyStore;
let app: ReturnType<typeof bridgeApp>;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "flow-bridge-"));
  now = Date.parse("2026-12-25T08:00:00");
  store = new KeyStore(join(folder, "keys.json"));
  keys = {
    caller: store.add("ai-persona", "caller"),
    other: store.add("other app", "caller"),
    extension: store.add("extension", "extension"),
  };
  app = bridgeApp({
    queue: new JobQueue(new MemoryStore(), { dailyLimit: 3, now: () => now }),
    keys: store,
    claimWaitMs: 0,
  });
});
afterEach(() => rmSync(folder, { recursive: true }));

function send(method: string, path: string, key: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(`/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}
const claim = async (worker = "tab 1"): Promise<WorkerJob | null> =>
  ((await (await send("POST", "worker/claim", keys.extension, { worker })).json()) as { job: WorkerJob | null }).job;
const order = async (body: unknown = VIDEO, key: string = keys.caller): Promise<JobView> =>
  (await (await send("POST", "jobs", key, body)).json()) as JobView;
const hand = (id: string): Promise<Response> =>
  Promise.resolve(
    app.request(`/v1/worker/jobs/${id}/output?width=720&height=1280`, {
      method: "POST",
      headers: { authorization: `Bearer ${keys.extension}`, "content-type": "video/mp4" },
      body: new Uint8Array([7, 8, 9]),
    }),
  );

describe("the bridge", () => {
  it("takes an order, gives it to the extension and hands the file back", async () => {
    expect(await claim()).toBeNull();
    const job = await order();
    expect(job.status).toBe("queued");
    expect(await claim()).toEqual({ id: job.id, ...VIDEO, tall: false });
    expect((await hand(job.id)).status).toBe(200);
    expect(await (await send("GET", `jobs/${job.id}`, keys.caller)).json()).toMatchObject({
      status: "done",
      output: { mimeType: "video/mp4", bytes: 3, width: 720, height: 1280 },
    });
    const file = await send("GET", `jobs/${job.id}/output`, keys.caller);
    expect(file.headers.get("content-type")).toBe("video/mp4");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([7, 8, 9]));
  });

  it("needs the right kind of key, and shows a job only to the app that ordered it", async () => {
    await claim();
    const job = await order();
    expect((await app.request("/v1/status")).status).toBe(401);
    expect((await send("GET", "status", "fb_wrong")).status).toBe(401);
    expect((await send("GET", "worker/status", keys.extension)).status).toBe(200);
    expect((await send("GET", "worker/status", keys.caller)).status).toBe(403);
    expect((await send("POST", "worker/claim", keys.caller)).status).toBe(403);
    expect((await send("POST", "jobs", keys.extension, VIDEO)).status).toBe(403);
    expect((await send("GET", `jobs/${job.id}`, keys.other)).status).toBe(404);
    expect(readFileSync(join(folder, "keys.json"), "utf8")).not.toContain(keys.caller);
    store.remove("ai-persona");
    expect((await send("GET", `jobs/${job.id}`, keys.caller)).status).toBe(401);
  });

  it("does one job at a time, and never starts a lost one again", async () => {
    await claim();
    const first = await order();
    const second = await order({ kind: "image", prompt: "a cafe" });
    expect((await claim())?.id).toBe(first.id);
    expect(await claim("tab 2")).toBeNull();
    now += 11 * 60_000;
    expect((await claim("tab 2"))?.id).toBe(second.id);
    expect(await (await send("GET", `jobs/${first.id}`, keys.caller)).json()).toMatchObject({ status: "failed" });
    expect((await hand(first.id)).status).toBe(409);
  });

  it("goes on at once when the tab was reloaded in the middle of a job", async () => {
    await claim();
    const lost = await order();
    const next = await order({ kind: "image", prompt: "a cafe" });
    await claim();
    expect((await claim())?.id).toBe(next.id);
    const { status, error } = (await (await send("GET", `jobs/${lost.id}`, keys.caller)).json()) as JobView;
    expect(status).toBe("failed");
    expect(error).toContain("reloaded");
  });

  it("gives an app that asks again the same job, until it has the file", async () => {
    await claim();
    const job = await order();
    expect((await order()).id).toBe(job.id);
    expect((await order(VIDEO, keys.other)).id).not.toBe(job.id);
    await claim();
    await hand(job.id);
    expect(await order()).toMatchObject({ id: job.id, status: "done" });
    await send("GET", `jobs/${job.id}/output`, keys.caller);
    expect((await order()).id).not.toBe(job.id);
  });

  it("stops everything when Flow wants a person, until Resume", async () => {
    await claim();
    const running = await order();
    const waiting = await order({ kind: "image", prompt: "a cafe" });
    await claim();
    await send("POST", `worker/jobs/${running.id}/fail`, keys.extension, { message: "unusual activity" });
    await send("POST", "worker/pause", keys.extension, { reason: "unusual activity" });
    expect(await (await send("GET", `jobs/${waiting.id}`, keys.caller)).json()).toMatchObject({ status: "failed" });
    const refused = await send("POST", "jobs", keys.caller, VIDEO);
    expect(refused.status).toBe(503);
    expect(((await refused.json()) as { error: string }).error).toContain("unusual activity");
    await send("POST", "worker/resume", keys.extension);
    expect((await order()).status).toBe("queued");
  });

  it("refuses without a Flow tab, over the daily limit, and for bad orders", async () => {
    expect((await send("POST", "jobs", keys.caller, VIDEO)).status).toBe(503);
    await claim();
    for (const body of [{}, { kind: "audio", prompt: "x" }, { kind: "image", prompt: " " }])
      expect((await send("POST", "jobs", keys.caller, body)).status).toBe(400);
    const svg = { ...VIDEO, files: [{ name: "x", mimeType: "image/svg+xml", data: "AQID" }] };
    expect((await send("POST", "jobs", keys.caller, svg)).status).toBe(400);
    for (const prompt of ["a", "b", "c"]) await order({ kind: "image", prompt });
    expect((await send("POST", "jobs", keys.caller, VIDEO)).status).toBe(429);
    now += 24 * 60 * 60_000;
    await claim();
    const status = (await (await send("GET", "status", keys.caller)).json()) as BridgeStatus;
    expect(status).toMatchObject({ extension: true, usedToday: 0 });
  });

  it("tells the extension when a picture must be tall", async () => {
    await claim();
    await order({ kind: "image", prompt: "a cafe", tall: true });
    expect(await claim()).toMatchObject({ kind: "image", tall: true });
    expect((await send("POST", "jobs", keys.caller, { kind: "image", prompt: "x", tall: "yes" })).status).toBe(400);
  });

  it("takes back a job that has not started, but not one that has", async () => {
    await claim();
    const job = await order();
    expect((await send("DELETE", `jobs/${job.id}`, keys.caller)).status).toBe(200);
    const next = await order();
    expect(next.id).not.toBe(job.id);
    await claim();
    expect((await send("DELETE", `jobs/${next.id}`, keys.caller)).status).toBe(409);
  });
});

it("a waiting extension gets a new job at once, and one that left does not swallow it", async () => {
  const queue = new JobQueue(new MemoryStore(), { dailyLimit: 5 });
  const left = new AbortController();
  const gone = queue.next("tab", 5_000, left.signal);
  await Promise.resolve();
  left.abort();
  expect(await gone).toBeNull();
  const waiting = queue.next("tab", 5_000);
  await Promise.resolve();
  const job = await queue.create("app", { kind: "image", prompt: "x", files: [], tall: false });
  expect((await waiting)?.id).toBe(job.id);
  expect(job.status).toBe("running");
});
