import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type {
  AntigravityAccountStatus, AntigravityAuthMode, WatermarkItemView, WatermarkMediaSlice, WatermarkRunner, WatermarkStatusView,
} from "../src/watermark/types";
import { classifyWatermarkMedia, cleanUploadFilename, validateMediaUrl, WatermarkService } from "../src/watermark/service";
import { LocalWatermarkRunner } from "../src/watermark/runner-node";
import * as acp from "../src/watermark/acp";
import { matchesPythonScript, spawnBinSync } from "../src/watermark/acp";
import { createWatermarkFeature } from "../src/watermark/local";
import { makeApp } from "../src/server/app";
import { buildContainer } from "../src/server/build";
import { macRuntime } from "../src/server/container";
import { testConfig } from "./helpers";

class FakeWatermarkRunner implements WatermarkRunner {
  account: AntigravityAccountStatus = {
    supported: true,
    authMode: "oauth",
    apiKeySet: true,
    authenticated: true,
    available: true,
    models: [
      { id: "gemini-4-neon", name: "Gemini 4 Neon", default: true, efforts: ["low", "medium", "high"], defaultEffort: "high" },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", default: false, efforts: [] },
    ],
  };
  items: WatermarkItemView[] = [];
  logsByItem = new Map<string, string[]>();
  startedOpts: { model: string; effort?: string | null; minutes: number | null } | null = null;
  startedItemId: string | undefined;
  authActions: string[] = [];
  stopped = false;
  stoppedItemId: string | undefined;
  bytes = new TextEncoder().encode("0123456789");
  seq = 0;

  async accountStatus(): Promise<AntigravityAccountStatus> {
    return this.account;
  }
  async setAuthMode(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus> {
    this.account = { ...this.account, authMode: mode };
    return this.account;
  }
  async changeAuth(action: "authenticate" | "sign-out" | "cancel" | "submit-code", code?: string): Promise<AntigravityAccountStatus> {
    this.authActions.push(code ? `${action}:${code}` : action);
    return this.account;
  }
  async status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    const target = (itemId ? this.items.find((x) => x.id === itemId) : null) ?? this.items[0] ?? null;
    const logs = target ? (this.logsByItem.get(target.id) ?? []).slice(logOffset) : [];
    return {
      supported: true,
      running: false,
      activeItemId: null,
      uploading: false,
      fetchingUrl: false,
      items: this.items,
      logsItemId: target?.id ?? null,
      logs,
      logOffset,
      logNext: logOffset + logs.length,
      logMore: false,
    };
  }
  async uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView> {
    const c = classifyWatermarkMedia(filename)!;
    const id = `item-${++this.seq}`;
    const item: WatermarkItemView = {
      id,
      media: { name: filename, kind: c.kind, mime: c.mime, bytes: bytes.byteLength, width: 1280, height: 720, durationSec: c.kind === "video" ? 10 : null, sourceUrl: null },
      hasThumb: true,
      status: "ready",
      model: null,
      effort: null,
      started: null,
      finished: null,
      deadline: 0,
      phase: "Ready",
      progress: null,
      cancel: false,
      error: null,
      logCount: 1,
      result: null,
    };
    this.items.push(item);
    this.logsByItem.set(id, [`log for ${filename}`]);
    return item;
  }
  async fetchFromUrl(url: string): Promise<WatermarkItemView> {
    const id = `item-${++this.seq}`;
    const item: WatermarkItemView = {
      id,
      media: { name: "clip.mp4", kind: "video", mime: "video/mp4", bytes: 42, width: 1920, height: 1080, durationSec: 12, sourceUrl: url },
      hasThumb: true,
      status: "ready",
      model: null,
      effort: null,
      started: null,
      finished: null,
      deadline: 0,
      phase: "Ready",
      progress: null,
      cancel: false,
      error: null,
      logCount: 1,
      result: null,
    };
    this.items.push(item);
    this.logsByItem.set(id, [`log for ${url}`]);
    return item;
  }
  async removeItem(itemId: string): Promise<void> {
    this.items = this.items.filter((x) => x.id !== itemId);
    this.logsByItem.delete(itemId);
  }
  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
    const map = new Map(this.items.map((x) => [x.id, x]));
    this.items = ids.map((id) => map.get(id)).filter((x): x is WatermarkItemView => Boolean(x));
    return this.items;
  }
  async start(opts: { model: string; effort?: string | null; minutes: number | null }, itemId?: string) {
    this.startedOpts = opts;
    this.startedItemId = itemId;
    return { started: true as const, count: itemId === undefined ? this.items.length || 1 : 1 };
  }
  async stop(itemId?: string) {
    if (itemId === undefined) this.stopped = true;
    else this.stoppedItemId = itemId;
    return { stopping: true };
  }
  async readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    if (!this.items.some((x) => x.id === itemId)) return null;
    return { bytes: new Uint8Array([0xff, 0xd8, 0xff]), mime: "image/jpeg" };
  }
  async readMedia(itemId: string, which: "before" | "after", rangeHeader?: string | null): Promise<WatermarkMediaSlice | null> {
    if (!this.items.some((x) => x.id === itemId)) return null;
    if (rangeHeader === "bytes=2-5") {
      return { bytes: this.bytes.slice(2, 6), total: this.bytes.byteLength, start: 2, end: 5, partial: true, mime: "video/mp4", name: which + ".mp4" };
    }
    return { bytes: this.bytes, total: this.bytes.byteLength, start: 0, end: this.bytes.byteLength - 1, partial: false, mime: "video/mp4", name: which + ".mp4" };
  }
}

describe("watermark domain rules", () => {
  it("classifies videos and images and rejects unsupported files", () => {
    expect(classifyWatermarkMedia("clip.MP4")?.kind).toBe("video");
    expect(classifyWatermarkMedia("photo.webp")?.kind).toBe("image");
    expect(classifyWatermarkMedia("notes.txt")).toBeNull();
    expect(() => cleanUploadFilename("bad<name>.mp4")).toThrow();
    expect(() => cleanUploadFilename("doc.pdf")).toThrow();
    expect(cleanUploadFilename("folder/demo.png")).toBe("demo.png");
  });

  it("validates internet URLs and blocks loopback / private hosts", () => {
    expect(validateMediaUrl("https://www.youtube.com/watch?v=abc")).toBe("https://www.youtube.com/watch?v=abc");
    expect(validateMediaUrl("https://www.facebook.com/reel/123")).toBe("https://www.facebook.com/reel/123");
    expect(() => validateMediaUrl("file:///C:/video.mp4")).toThrow();
    expect(() => validateMediaUrl("http://localhost:8787/x.mp4")).toThrow();
    expect(() => validateMediaUrl("http://127.0.0.1/x.mp4")).toThrow();
    expect(() => validateMediaUrl("http://192.168.1.5/x.mp4")).toThrow();
    expect(() => validateMediaUrl("not-a-url")).toThrow();
  });

  it("validates Antigravity model, effort, and time limit options", async () => {
    const fake = new FakeWatermarkRunner();
    const svc = new WatermarkService(fake);
    await expect(svc.start({ model: "", minutes: 15 })).rejects.toThrow(/Select an Antigravity model/);
    await expect(svc.start({ model: "unknown-model", minutes: 15 })).rejects.toThrow(/not available/);
    await expect(svc.start({ model: "gemini-4-neon", effort: "bogus", minutes: 15 })).rejects.toThrow(/effort/);
    await expect(svc.start({ model: "gemini-4-neon", minutes: 0 })).rejects.toThrow(/Time limit/);
    await expect(svc.start({ model: "gemini-4-neon", effort: "high", minutes: null })).resolves.toEqual({ started: true, count: 1 });
    expect(fake.startedOpts).toEqual({ model: "gemini-4-neon", effort: "high", minutes: null });
  });

  it("completely disables watermark routes when FEATURE_WATERMARK_REMOVAL is false", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aip-wm-off-"));
    const cfg = { ...testConfig(dir), features: { watermarkRemoval: false } };
    const rt = await macRuntime(cfg, ":memory:");
    expect(rt.watermark).toBeNull();
    const c = buildContainer(cfg, rt);
    await c.tuning.load();
    await c.auth.setAccount("owner@example.com", "correct horse");
    const appOff = makeApp(c);
    const login = await appOff.request("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }), headers: { "Content-Type": "application/json" } });
    const ck = login.headers.get("set-cookie")!.split(";")[0];
    expect((await appOff.request("/api/watermark/status", { headers: { cookie: ck } })).status).toBe(404);
    const st = await (await appOff.request("/api/status", { headers: { cookie: ck } })).json();
    expect(st.features.watermarkRemoval).toBe(false);
  });

  it("defaults to OAuth and blocks api-key mode when ANTIGRAVITY_API_KEY is empty", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aip-wm-nokey-"));
    const runner = new LocalWatermarkRunner(dir, "");
    const st = await runner.setAuthMode("api-key");
    expect(st.supported).toBe(true);
    expect(st.authMode).toBe("api-key");
    expect(st.apiKeySet).toBe(false);
    expect(st.authenticated).toBe(false);
    expect(st.available).toBe(false);
    expect(st.blocked).toMatch(/ANTIGRAVITY_API_KEY/);
  });

  it("matches valid probe/repair python commands across quotes while blocking shell chaining", () => {
    const dir = mkdtempSync(join(tmpdir(), "aip-wm-cmd-"));
    const script = join(dir, "studio_write_probe.py");
    writeFileSync(script, "print('ok')", "utf8");
    const py = process.execPath;
    const expected = `${py} '${script}'`;
    expect(matchesPythonScript(expected, expected, py, dir, "studio_write_probe.py")).toBe(true);
    expect(matchesPythonScript(`python "${script}"`, expected, py, dir, "studio_write_probe.py")).toBe(true);
    expect(matchesPythonScript(`python studio_write_probe.py`, expected, py, dir, "studio_write_probe.py", dir)).toBe(true);
    expect(matchesPythonScript(`python "${script}" ; whoami`, expected, py, dir, "studio_write_probe.py")).toBe(false);
    expect(matchesPythonScript(`python -c "import os"`, expected, py, dir, "studio_write_probe.py")).toBe(false);
    expect(matchesPythonScript(expected, `${py} '${join(dir, "repair.py")}'`, py, dir, "repair.py")).toBe(false);
  });
});

it("stops and retries items individually while the rest of the batch continues", async ({ onTestFinished }) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=", "base64");
  const runner = new LocalWatermarkRunner(mkdtempSync(join(tmpdir(), "aip-wm-stop-")), "");
  const first = await runner.uploadFile("first.png", png);
  const second = await runner.uploadFile("second.png", png);
  const third = await runner.uploadFile("third.png", png);
  const run = vi.spyOn(acp, "runAntigravityRemoval");
  onTestFinished(() => { run.mockRestore(); });
  const complete = async ({ outputPath }: { outputPath: string }) => {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, png);
  };
  run.mockImplementationOnce(({ signal }) => new Promise<void>((resolve) => {
    signal?.addEventListener("abort", () => resolve(), { once: true });
  }));
  run.mockImplementationOnce(complete);

  await runner.start({ model: "test-model", minutes: null });
  expect(await runner.stop(second.id)).toEqual({ stopping: true });
  expect((await runner.status()).items.map((item) => item.status)).toEqual(["running", "cancelled", "queued"]);
  expect(await runner.stop(first.id)).toEqual({ stopping: true });
  await vi.waitFor(async () => {
    const status = await runner.status();
    expect(status.running).toBe(false);
    expect(status.items.map((item) => item.status)).toEqual(["cancelled", "cancelled", "completed"]);
  });
  expect(run).toHaveBeenCalledTimes(2);
  expect(await runner.stop(third.id)).toEqual({ stopping: false });

  let finishFirstRetry!: () => void;
  const firstRetry = new Promise<void>((resolve) => { finishFirstRetry = resolve; });
  run.mockImplementationOnce(async (opts) => {
    await firstRetry;
    await complete(opts);
  });
  run.mockImplementationOnce(complete);

  const retry = { model: "retry-model", effort: "high", minutes: 1 };
  try {
    expect(await runner.start(retry, first.id)).toEqual({ started: true, count: 1 });
    expect((await runner.status()).items.map((item) => item.status)).toEqual(["running", "cancelled", "completed"]);
    expect(await runner.start(retry, second.id)).toEqual({ started: true, count: 1 });
    expect((await runner.status()).items.map((item) => item.status)).toEqual(["running", "queued", "completed"]);
    await expect(runner.start(retry, second.id)).rejects.toThrow("Only stopped items can be retried.");
  } finally {
    finishFirstRetry();
  }
  await vi.waitFor(async () => {
    const status = await runner.status();
    expect(status.running).toBe(false);
    expect(status.items.map((item) => item.status)).toEqual(["completed", "completed", "completed"]);
  });
  expect(run).toHaveBeenCalledTimes(4);
  expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ model: "retry-model", effort: "high" }));
});

describe("watermark API routes", () => {
  const root = mkdtempSync(join(tmpdir(), "aip-wm-"));
  const fake = new FakeWatermarkRunner();
  let raw: ReturnType<typeof makeApp>;
  let cookie = "";
  const app = { request: (path: string, init: RequestInit = {}) => raw.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } }) };

  beforeAll(async () => {
    const cfg = { ...testConfig(root), features: { watermarkRemoval: true } };
    const rt = { ...(await macRuntime(cfg, ":memory:")), watermark: createWatermarkFeature(fake, "") };
    const c = buildContainer(cfg, rt);
    await c.tuning.load();
    raw = makeApp(c);
    await c.auth.setAccount("owner@example.com", "correct horse");
    const res = await raw.request("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }), headers: { "Content-Type": "application/json" } });
    cookie = res.headers.get("set-cookie")!.split(";")[0];
  });

  it("requires login for all /api/watermark endpoints", async () => {
    expect((await raw.request("/api/watermark/status")).status).toBe(401);
    expect((await raw.request("/api/watermark/account")).status).toBe(401);
  });

  it("supports combined upload+URL queue, thumbs, reorder, remove, per-item logs, auth, and range preview", async () => {
    const acc = await (await app.request("/api/watermark/account")).json();
    expect(acc.models[0].id).toBe("gemini-4-neon");

    const up = await app.request("/api/watermark/upload", {
      method: "POST",
      headers: { "x-file-name": encodeURIComponent("sample.png"), "content-type": "application/octet-stream" },
      body: new Uint8Array([1, 2, 3, 4]),
    });
    expect(up.status).toBe(200);
    const item1 = (await up.json()) as WatermarkItemView;
    expect(item1.media.kind).toBe("image");

    const fromUrl = await app.request("/api/watermark/url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    });
    expect(fromUrl.status).toBe(200);
    const item2 = (await fromUrl.json()) as WatermarkItemView;
    expect(item2.media.sourceUrl).toContain("youtube.com");

    // Thumbnail endpoint works for items in queue
    const thumb = await app.request(`/api/watermark/items/${item2.id}/thumb`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("content-type")).toBe("image/jpeg");

    // Per-item log switching
    const st2 = await (await app.request(`/api/watermark/status?item=${item2.id}`)).json();
    expect(st2.items.map((x: WatermarkItemView) => x.id)).toEqual([item1.id, item2.id]);
    expect(st2.logsItemId).toBe(item2.id);
    expect(st2.logs[0]).toContain("youtube.com");

    // Reorder items
    const reordered = await app.request("/api/watermark/reorder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [item2.id, item1.id] }),
    });
    expect(reordered.status).toBe(200);
    expect(((await reordered.json()) as WatermarkItemView[]).map((x) => x.id)).toEqual([item2.id, item1.id]);

    // Start & range media preview
    const start = await app.request("/api/watermark/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gemini-4-neon", effort: "high", minutes: 15 }),
    });
    expect(start.status).toBe(200);
    expect((await start.json()).count).toBe(2);

    const stopItem = await app.request(`/api/watermark/items/${item2.id}/stop`, { method: "POST" });
    expect(stopItem.status).toBe(200);
    expect(fake.stoppedItemId).toBe(item2.id);
    expect(fake.stopped).toBe(false);

    const retry = await app.request(`/api/watermark/items/${item2.id}/retry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gemini-4-neon", minutes: null }),
    });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ started: true, count: 1 });
    expect(fake.startedItemId).toBe(item2.id);

    const partial = await app.request(`/api/watermark/media/${item1.id}/after`, { headers: { range: "bytes=2-5" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await partial.text()).toBe("2345");

    const dl = await app.request(`/api/watermark/media/${item1.id}/after?download=1`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toContain("attachment");

    // Remove item
    const del = await app.request(`/api/watermark/items/${item1.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect((await (await app.request("/api/watermark/status")).json()).items.map((x: WatermarkItemView) => x.id)).toEqual([item2.id]);

    const stop = await app.request("/api/watermark/stop", { method: "POST" });
    expect(stop.status).toBe(200);
    expect(fake.stopped).toBe(true);

    // Switch between API key and OAuth + in-web login actions
    const toKey = await app.request("/api/watermark/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "api-key" }) });
    expect(toKey.status).toBe(200);
    expect((await toKey.json()).authMode).toBe("api-key");

    const toOAuth = await app.request("/api/watermark/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "oauth" }) });
    expect(toOAuth.status).toBe(200);
    expect((await toOAuth.json()).authMode).toBe("oauth");

    const badMode = await app.request("/api/watermark/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "bogus" }) });
    expect(badMode.status).toBe(400);

    const oauth = await app.request("/api/watermark/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "authenticate" }) });
    expect(oauth.status).toBe(200);
    const badCode = await app.request("/api/watermark/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "submit-code", code: "   " }) });
    expect(badCode.status).toBe(400);
    const goodCode = await app.request("/api/watermark/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "submit-code", code: "abc123" }) });
    expect(goodCode.status).toBe(200);
    const cancel = await app.request("/api/watermark/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
    expect(cancel.status).toBe(200);
    expect(fake.authActions).toEqual(["authenticate", "submit-code:abc123", "cancel"]);
  });

  it("spawnBinSync executes node cleanly across OSes", () => {
    const res = spawnBinSync(process.execPath, ["-e", "process.stdout.write('ok')"], { encoding: "utf8", windowsHide: true });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe("ok");
  });
});
