import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import type { IntegrationView } from "@/app/integration-view";
import { buildPlatform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { buildBrowserModule, type BrowserModule, type BrowserOrder } from "@/modules/browser";
import type { WorkerJob } from "@/modules/browser/domain/valueobject/worker-job";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

const MINUTE = 60_000;
const JPEG = { mimeType: "image/jpeg", width: 1080, height: 1350 };
const order = (over: Partial<BrowserOrder> = {}): BrowserOrder => ({
  service: "Moonbook",
  kind: "image",
  prompt: "a cafe in the rain",
  pictures: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", name: "a.png" }],
  tall: false,
  timeoutMs: 4 * MINUTE,
  ...over,
});

async function memoryRuntime(): Promise<Runtime> {
  const config = testConfig(mkdtempSync(join(tmpdir(), "aip-browser-")));
  return { ...(await localRuntime(config, ":memory:")), media: new MemoryStore(), mailer: new MemoryMailer() };
}

describe("work for the user's own browser", () => {
  let now: number;
  let store: MemoryStore;
  let browser: BrowserModule;
  /** Called while the app waits: the extension does something meanwhile. */
  let meanwhile: () => Promise<void>;

  beforeEach(async () => {
    now = 1_000_000_000;
    store = new MemoryStore();
    meanwhile = async () => undefined;
    browser = buildBrowserModule({
      database: (await memoryRuntime()).database,
      personaId: "t_a",
      mediaStore: store,
      clock: { now: () => now },
      wait: async (ms) => {
        now += ms;
        await meanwhile();
      },
    });
    await browser.browserLinkService.connect();
  });

  const claim = (worker: string = "tab-1"): Promise<WorkerJob | null> => browser.browserWorkerService.claim(worker);
  /** The extension takes the next job and hands in this file. */
  const makeOne = async (bytes: number[] = [7]): Promise<void> => {
    meanwhile = async () => undefined;
    const job: WorkerJob | null = await claim();
    if (job) await browser.browserWorkerService.finish(job.id, new Uint8Array(bytes), JPEG);
  };

  it("hands a job with its pictures to the extension and the result back, and keeps no file", async () => {
    await claim();
    let taken: WorkerJob | null = null;
    meanwhile = async () => {
      meanwhile = async () => undefined;
      taken = await claim();
      await browser.browserWorkerService.finish(taken!.id, new Uint8Array([7, 7]), JPEG);
    };
    const media = await browser.browserJobs.make(order({ tall: true }));
    expect(media).toEqual({ ...JPEG, bytes: new Uint8Array([7, 7]) });
    expect(taken).toMatchObject({
      kind: "image",
      prompt: "a cafe in the rain",
      tall: true,
      files: [{ name: "a.png", mimeType: "image/png", data: "AQID" }],
    });
    expect([...store.files.keys()]).toEqual([]);
  });

  it("says what is missing before anything is ordered", async () => {
    await expect(browser.browserJobs.make(order())).rejects.toThrow("No Moonbook tab is ready for jobs");
    expect(await browser.browserJobs.connected()).toBe(false);
    await claim();
    expect(await browser.browserJobs.connected()).toBe(true);
    expect(await browser.browserJobs.check("Moonbook")).toBe("Moonbook tab connected, 0 of 30 jobs used in 24 hours");
    now += 2 * MINUTE;
    await expect(browser.browserJobs.check("Moonbook")).rejects.toMatchObject({ code: "unavailable" });
    await browser.browserLinkService.disconnect();
    await expect(browser.browserJobs.check("Moonbook")).rejects.toThrow("Connect your browser for Moonbook");
    expect(store.files.size).toBe(0);
  });

  it("takes back a job no tab started, and never makes a started one twice", async () => {
    await claim();
    await expect(browser.browserJobs.make(order())).rejects.toMatchObject({ code: "unavailable" });
    expect(await claim()).toBeNull();

    let job: WorkerJob | null = null;
    meanwhile = async () => {
      job ??= await claim();
    };
    await expect(browser.browserJobs.make(order())).rejects.toThrow("not made twice");
    meanwhile = async () => undefined;
    await browser.browserWorkerService.finish(job!.id, new Uint8Array([5]), JPEG);
    // Asked again: the file that came late, at once and without another job.
    expect((await browser.browserJobs.make(order())).bytes).toEqual(new Uint8Array([5]));
    expect(await claim()).toBeNull();
    expect((await browser.browserLinkService.status()).usedToday).toBe(1);
  });

  it("starts one job at a time and gives up the one a reloaded tab lost", async () => {
    await claim();
    let first: WorkerJob | null = null;
    let second: WorkerJob | null = null;
    meanwhile = async () => {
      meanwhile = async () => undefined;
      first = await claim("tab-1");
      const other = browser.browserJobs.make(order({ prompt: "another" })).catch(() => undefined);
      second = await claim("tab-2");
      await claim("tab-1");
      void other;
    };
    await expect(browser.browserJobs.make(order())).rejects.toThrow("lost this job");
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    await expect(browser.browserWorkerService.finish(first!.id, new Uint8Array([1]), JPEG)).rejects.toThrow(
      "not running",
    );
  });

  it("stops everything when the service asks for a person, until the user resumes", async () => {
    await claim();
    meanwhile = async () => {
      meanwhile = async () => undefined;
      await browser.browserWorkerService.pause("unusual activity.");
    };
    await expect(browser.browserJobs.make(order())).rejects.toThrow("Paused: unusual activity.");
    await expect(browser.browserJobs.make(order())).rejects.toMatchObject({ code: "unavailable" });
    await browser.browserWorkerService.resume();
    meanwhile = makeOne;
    expect((await browser.browserJobs.make(order())).bytes).toEqual(new Uint8Array([7]));
  });

  it("stops at the daily limit", async () => {
    await claim();
    for (let made = 0; made < 30; made++) {
      meanwhile = makeOne;
      await browser.browserJobs.make(order());
    }
    await expect(browser.browserJobs.make(order())).rejects.toThrow("limit of 30 jobs");
    now += 25 * 60 * MINUTE;
    await claim();
    meanwhile = makeOne;
    expect((await browser.browserJobs.make(order())).mimeType).toBe("image/jpeg");
    await browser.prune(now + 1);
    expect((await browser.browserLinkService.status()).usedToday).toBe(0);
  });

  it("refuses a file of the wrong kind, and orders again when a finished file was deleted", async () => {
    await claim();
    meanwhile = async () => {
      const job: WorkerJob | null = await claim();
      if (!job) return;
      const video = { ...JPEG, mimeType: "video/mp4" };
      await expect(browser.browserWorkerService.finish(job.id, new Uint8Array([1]), video)).rejects.toThrow(
        "Not a picture",
      );
      await browser.browserWorkerService.finish(job.id, new Uint8Array([1]), JPEG);
      store.files.clear();
    };
    await expect(browser.browserJobs.make(order())).rejects.toThrow("file was deleted");
    meanwhile = makeOne;
    expect((await browser.browserJobs.make(order())).bytes).toEqual(new Uint8Array([7]));
  });
});

describe("the extension's requests to the app", () => {
  let app: Hono;
  let alice: string;

  /** As Chrome sends them for an extension: from another site, without a cookie. */
  const worker = async (key: string, path: string, body?: string, type = "application/json"): Promise<Response> =>
    app.request(`/api/browser/worker/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": type,
        "sec-fetch-site": "cross-site",
        origin: "chrome-extension://abc",
      },
      ...(body === undefined ? {} : { body }),
    });
  const send = async (method: string, path: string, cookie: string): Promise<Response> =>
    app.request(path, { method, headers: { cookie } });
  const newKey = async (cookie: string): Promise<string> =>
    (await readJson<{ key: string }>(await send("POST", "/api/browser/key", cookie))).key;
  const register = async (email: string): Promise<string> => {
    const response: Response = await app.request("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "a long password" }),
    });
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  const flowOf = async (cookie: string): Promise<IntegrationView | undefined> =>
    (await readJson<IntegrationView[]>(await send("GET", "/api/integrations", cookie))).find(
      ({ browser }) => browser !== null,
    );

  beforeEach(async () => {
    const runtime: Runtime = await memoryRuntime();
    app = makeApp(
      buildPlatform(testConfig(mkdtempSync(join(tmpdir(), "aip-browser-"))), { ...runtime, clientIp: () => "9.9.9.9" }),
    );
    alice = await register("alice@example.com");
  });

  it("needs a session to make a key, and the key for everything else", async () => {
    expect((await send("POST", "/api/browser/key", "")).status).toBe(401);
    expect((await worker("bw_wrong", "status")).status).toBe(401);
    const key: string = await newKey(alice);
    expect(key).toMatch(/^bw_[0-9a-f]{64}$/);
    const status: Response = await worker(key, "status");
    expect(status.headers.get("cache-control")).toBe("no-store");
    expect(await readJson(status)).toMatchObject({ linked: true, connected: false, paused: null, dailyLimit: 30 });
    // The key opens the extension's part only.
    expect((await app.request("/api/integrations", { headers: { authorization: `Bearer ${key}` } })).status).toBe(401);
  });

  it("works for its own persona only, until another key is made or it is disconnected", async () => {
    const bob: string = await register("bob@example.com");
    const [aliceKey, bobKey] = [await newKey(alice), await newKey(bob)];
    expect((await worker(aliceKey, "pause", JSON.stringify({ reason: "Prove you are human." }))).status).toBe(200);
    expect((await flowOf(alice))?.browser?.paused).toBe("Prove you are human.");
    expect((await flowOf(bob))?.browser?.paused).toBeNull();
    expect((await worker(bobKey, "jobs/unknown/fail", "{}")).status).toBe(409);

    const next: string = await newKey(alice);
    expect((await worker(aliceKey, "status")).status).toBe(401);
    expect((await worker(next, "status")).status).toBe(200);
    expect((await send("DELETE", "/api/integrations/flow/connection", alice)).status).toBe(200);
    expect((await worker(next, "status")).status).toBe(401);
    expect((await flowOf(alice))?.browser?.linked).toBe(false);
    expect((await worker(bobKey, "status")).status).toBe(200);
  });

  it("slows down guessing, but never stops a right key", async () => {
    const key: string = await newKey(alice);
    const answers: number[] = [];
    for (let guess = 0; guess < 52; guess++) answers.push((await worker(`bw_${guess}`, "status")).status);
    expect(answers[0]).toBe(401);
    expect(answers.at(-1)).toBe(429);
    expect((await worker(key, "status")).status).toBe(200);
  });

  it("other changes from another website stay refused", async () => {
    const response: Response = await app.request("/api/browser/key", {
      method: "POST",
      headers: { cookie: alice, "sec-fetch-site": "cross-site" },
    });
    expect(response.status).toBe(403);
  });
});
