import { CUSTOM_WATERMARK_SCRIPTS } from "../../src/modules/watermark/domain/custom-scripts";
import { getScriptsDir, listCustomWatermarkScripts } from "../../src/modules/watermark/infra/custom-scripts-node";
import * as exportScript from "../../src/modules/watermark/infra/export-script-node";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/modules/shared/infra/config/config-node";
import type {
  AntigravityAccountStatus,
  AntigravityAuthMode,
  WatermarkItemView,
  WatermarkMediaSlice,
  WatermarkRunOptions,
  WatermarkRunner,
  WatermarkStatusView,
} from "../../src/modules/watermark/domain/types";
import {
  classifyWatermarkMedia,
  cleanUploadFilename,
  validateMediaUrl,
  WatermarkService,
} from "../../src/modules/watermark/domain/service";
import { LocalWatermarkRunner } from "../../src/modules/watermark/infra/runner-node";
import * as acp from "../../src/modules/watermark/infra/legacy-agy/acp";
import * as customRunner from "../../src/modules/watermark/infra/custom-runner-node";
import { matchesNodeScript, spawnBinSync } from "../../src/modules/watermark/infra/legacy-agy/acp";
import { createWatermarkFeature } from "../../src/modules/watermark/infra/local";
import { makeApp } from "../../src/app/app";
import { buildContainer } from "../../src/app/build";
import { localRuntime } from "../../src/app/container";
import { readJson, testConfig } from "../support/helpers";

const testProfile: { path: string | null } = vi.hoisted(() => ({ path: null as string | null }));
vi.mock("node:os", async (importOriginal) => {
  const os: typeof import("node:os") = await importOriginal<typeof import("node:os")>();
  return { ...os, homedir: () => testProfile.path ?? os.homedir() };
});

const skipStaticScripts: {
  classifyFn: () => Promise<null>;
  exportScriptFn: () => Promise<{ exported: boolean; reason: string }>;
} = {
  classifyFn: async () => null,
  exportScriptFn: async () => ({ exported: false, reason: "Not under test" }),
};

it.for(["save output", "cancel", "invalid session ID"])(
  "cleans the OAuth conversation only after saving output (%s)",
  async (outcome, { onTestFinished }) => {
    const cwd: string = mkdtempSync(join(tmpdir(), "aip-wm-context-"));
    const actualSessionId: "1e305286-85a7-44d2-b5d1-40bdfe2ea627" = "1e305286-85a7-44d2-b5d1-40bdfe2ea627";
    const sessionId: "1e305286-85a7-44d2-b5d1-40bdfe2ea627" | "--older-than" =
      outcome === "invalid session ID" ? "--older-than" : actualSessionId;
    const cleanupLog: string = join(cwd, "cleanup.json");
    testProfile.path = cwd;
    vi.stubEnv("ANTIGRAVITY_CLI", process.execPath);
    onTestFinished(() => {
      testProfile.path = null;
      vi.unstubAllEnvs();
      acp.safeRm(cwd);
    });

    writeFileSync(
      join(cwd, "acp"),
      `
    const fs = require("node:fs");
    const input = require("node:readline").createInterface({ input: process.stdin });
    input.on("line", (line) => {
      const request = JSON.parse(line);
      const result = request.method === "session/new" ? { sessionId: ${JSON.stringify(sessionId)} } : {};
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }) + "\\n");
    });
    input.on("close", () => fs.writeFileSync("session-exited", ""));
  `,
    );
    writeFileSync(
      join(cwd, "conversations"),
      `
    const fs = require("node:fs");
    if (!fs.existsSync("session-exited") || fs.existsSync("cleanup.json")) process.exit(1);
    fs.writeFileSync("cleanup.json", JSON.stringify(process.argv.slice(2)));
  `,
    );

    const controller: AbortController = new AbortController();
    const handle: import("../../src/modules/watermark/infra/model/acp-session-handle").AcpSessionHandle =
      await acp.openAcpSession({
        cwd,
        authMode: "oauth",
        apiKey: "",
        signal: controller.signal,
        retainFailedContext: true,
        timeoutMs: 5_000,
      });
    if (outcome === "cancel") controller.abort();
    const closeOutcome: "output-saved" | undefined = outcome === "cancel" ? undefined : "output-saved";
    await Promise.all([handle.close(closeOutcome), handle.close(closeOutcome)]);

    if (outcome !== "save output") expect(existsSync(cleanupLog)).toBe(false);
    else expect(JSON.parse(readFileSync(cleanupLog, "utf8"))).toEqual(["clean", "--yes", actualSessionId]);
  },
);

it.for([
  { authMode: "oauth", outcome: "saved" },
  { authMode: "oauth", outcome: "invalid" },
  { authMode: "oauth", outcome: "copy fails" },
  { authMode: "api-key", outcome: "saved" },
  { authMode: "api-key", outcome: "invalid" },
] as const)(
  "handles a $outcome watermark output in $authMode mode",
  async ({ authMode, outcome }, { onTestFinished }) => {
    const profile: string = mkdtempSync(join(tmpdir(), "aip-wm-late-turn-"));
    const sessionId: "44ad585d-7107-4408-bf87-0774a6016ea4" = "44ad585d-7107-4408-bf87-0774a6016ea4";
    const scratch: string = join(profile, ".gemini", "antigravity-cli", "brain", sessionId, "scratch");
    const preload: string = join(profile, "fake-cli.cjs");
    const cleanupLog: string = join(profile, "cleanup.json");
    const isolatedProfileLog: string = join(profile, "isolated-profile.txt");
    const source: string = join(profile, "original.mp4");
    const output: string = join(profile, "clean.mp4");
    onTestFinished(() => {
      testProfile.path = null;
      vi.unstubAllEnvs();
      if (existsSync(isolatedProfileLog)) acp.safeRm(readFileSync(isolatedProfileLog, "utf8"));
      acp.safeRm(profile);
    });
    mkdirSync(scratch, { recursive: true });
    writeFileSync(source, "original");
    const cli: string = `
    const fs = require("node:fs");
    const path = require("node:path");
    const dirArg = process.argv.indexOf("--gemini-dir");
    const isolatedProfile = dirArg >= 0 ? process.argv[dirArg + 1] : null;
    const scratch = isolatedProfile
      ? path.join(isolatedProfile, "antigravity-cli", "brain", ${JSON.stringify(sessionId)}, "scratch")
      : ${JSON.stringify(scratch)};
    if (isolatedProfile) {
      fs.writeFileSync(${JSON.stringify(isolatedProfileLog)}, isolatedProfile);
      fs.mkdirSync(scratch, { recursive: true });
    }
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const { id, method } = JSON.parse(line);
      if (method === "session/prompt") {
        const staging = path.join(scratch, fs.readdirSync(scratch)[0]);
        fs.writeFileSync(path.join(staging, "studio-write-ready"), "ready");
        fs.writeFileSync(path.join(staging, "candidate.partial.mp4"), ${JSON.stringify(outcome === "invalid" ? "broken" : "rendered")});
        fs.renameSync(path.join(staging, "candidate.partial.mp4"), path.join(staging, "candidate.mp4"));
        // A successful render may leave the ACP turn open with no tool-completed event.
        if (${JSON.stringify(outcome !== "invalid")}) return;
      }
      const result = method === "session/new" ? {
        sessionId: ${JSON.stringify(sessionId)},
        modes: { availableModes: [{ id: "accept-edits" }] },
        models: { availableModels: [{ modelId: "test", name: "Test" }] },
      } : {};
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
    });
  `;
    const cleanup: string = `require("node:fs").writeFileSync(${JSON.stringify(cleanupLog)}, JSON.stringify(process.argv.slice(2)));`;
    // Node stands in for agy. Its preload seeds each entry script in the runner's temporary cwd.
    writeFileSync(
      preload,
      `
    const { basename } = require("node:path");
    const { writeFileSync } = require("node:fs");
    if (basename(process.cwd()).startsWith("aip-wm-agy-")) {
      if (basename(process.argv[1] || "") === "acp") writeFileSync("acp", ${JSON.stringify(cli)});
      if (basename(process.argv[1] || "") === "conversations") writeFileSync("conversations", ${JSON.stringify(cleanup)});
    }
  `,
    );
    testProfile.path = profile;
    vi.stubEnv("ANTIGRAVITY_CLI", process.execPath);
    vi.stubEnv("NODE_OPTIONS", `--require "${preload.replace(/\\/g, "/")}"`);

    if (outcome === "copy fails") mkdirSync(output);
    const onOutputReady: import("vitest").Mock<() => void> = vi.fn(() => expect(existsSync(cleanupLog)).toBe(false));
    const validateOutput: import("vitest").Mock<(candidate: string) => boolean> = vi.fn(
      (candidate: string) => readFileSync(candidate, "utf8") === "rendered",
    );
    const run: Promise<void | acp.AntigravityRemovalResult> = acp.runAntigravityRemoval({
      sourcePath: source,
      outputPath: output,
      kind: "video",
      authMode,
      apiKey: authMode === "api-key" ? "test-key" : "",
      model: "test",
      effort: null,
      referenceImages: [],
      frameSize: null,
      signal: new AbortController().signal,
      onPhase: () => {},
      onLog: () => {},
      onOutputReady,
      validateOutput,
    });
    if (outcome === "saved") {
      await run;
      expect(onOutputReady).toHaveBeenCalledOnce();
      expect(readFileSync(output, "utf8")).toBe("rendered");
    } else {
      await expect(run).rejects.toThrow(outcome === "invalid" ? /could not be decoded/ : /copyfile/i);
      expect(onOutputReady).not.toHaveBeenCalled();
    }
    expect(validateOutput).toHaveBeenCalledOnce();
    if (authMode === "oauth" && outcome === "saved") {
      expect(JSON.parse(readFileSync(cleanupLog, "utf8"))).toEqual(["clean", "--yes", sessionId]);
    } else {
      expect(existsSync(cleanupLog)).toBe(false);
    }
    if (authMode === "api-key") {
      expect(existsSync(readFileSync(isolatedProfileLog, "utf8"))).toBe(outcome !== "saved");
    }
  },
);

class FakeWatermarkRunner implements WatermarkRunner {
  account: AntigravityAccountStatus = {
    supported: true,
    authMode: "oauth",
    apiKeySet: true,
    authenticated: true,
    available: true,
    models: [
      {
        id: "gemini-4-neon",
        name: "Gemini 4 Neon",
        default: true,
        efforts: ["low", "medium", "high"],
        defaultEffort: "high",
      },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", default: false, efforts: [] },
    ],
  };
  items: WatermarkItemView[] = [];
  logsByItem: Map<string, string[]> = new Map<string, string[]>();
  startedOpts: WatermarkRunOptions | null = null;
  startedItemId: string | undefined;
  authActions: string[] = [];
  stopped: boolean = false;
  stoppedItemId: string | undefined;
  bytes: NodeJS.NonSharedUint8Array = new TextEncoder().encode("0123456789");
  seq: number = 0;

  async accountStatus(): Promise<AntigravityAccountStatus> {
    return this.account;
  }
  async setAuthMode(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus> {
    this.account = { ...this.account, authMode: mode };
    return this.account;
  }
  async changeAuth(
    action: "authenticate" | "sign-out" | "cancel" | "submit-code",
    code?: string,
  ): Promise<AntigravityAccountStatus> {
    this.authActions.push(code ? `${action}:${code}` : action);
    return this.account;
  }
  async status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    const target: WatermarkItemView | null =
      (itemId ? this.items.find((x) => x.id === itemId) : null) ?? this.items[0] ?? null;
    const logs: string[] = target ? (this.logsByItem.get(target.id) ?? []).slice(logOffset) : [];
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
    const c: {
      kind: import("../../src/modules/watermark/domain/types").WatermarkMediaKind;
      ext: string;
      mime: string;
    } = classifyWatermarkMedia(filename)!;
    const id: string = `item-${++this.seq}`;
    const item: WatermarkItemView = {
      id,
      media: {
        name: filename,
        kind: c.kind,
        mime: c.mime,
        bytes: bytes.byteLength,
        width: 1280,
        height: 720,
        durationSec: c.kind === "video" ? 10 : null,
        sourceUrl: null,
      },
      hasThumb: true,
      status: "ready",
      model: null,
      effort: null,
      started: null,
      finished: null,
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
    const id: string = `item-${++this.seq}`;
    const item: WatermarkItemView = {
      id,
      media: {
        name: "clip.mp4",
        kind: "video",
        mime: "video/mp4",
        bytes: 42,
        width: 1920,
        height: 1080,
        durationSec: 12,
        sourceUrl: url,
      },
      hasThumb: true,
      status: "ready",
      model: null,
      effort: null,
      started: null,
      finished: null,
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
    const map: Map<string, WatermarkItemView> = new Map(this.items.map((x) => [x.id, x]));
    this.items = ids.map((id) => map.get(id)).filter((x): x is WatermarkItemView => Boolean(x));
    return this.items;
  }
  async start(opts: WatermarkRunOptions, itemId?: string) {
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
  async readMedia(
    itemId: string,
    which: "before" | "after",
    rangeHeader?: string | null,
  ): Promise<WatermarkMediaSlice | null> {
    if (!this.items.some((x) => x.id === itemId)) return null;
    if (rangeHeader === "bytes=2-5") {
      return {
        bytes: this.bytes.slice(2, 6),
        total: this.bytes.byteLength,
        start: 2,
        end: 5,
        partial: true,
        mime: "video/mp4",
        name: which + ".mp4",
      };
    }
    return {
      bytes: this.bytes,
      total: this.bytes.byteLength,
      start: 0,
      end: this.bytes.byteLength - 1,
      partial: false,
      mime: "video/mp4",
      name: which + ".mp4",
    };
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

  it("validates Antigravity model and effort options", async () => {
    const fake: FakeWatermarkRunner = new FakeWatermarkRunner();
    const svc: WatermarkService = new WatermarkService(fake);
    await expect(svc.start({ model: "" })).rejects.toThrow(/Select an Antigravity model/);
    await expect(svc.start({ model: "unknown-model" })).rejects.toThrow(/not available/);
    await expect(svc.start({ model: "gemini-4-neon", effort: "bogus" })).rejects.toThrow(/effort/);
    await expect(svc.start({ model: "gemini-4-neon", effort: "high" })).resolves.toEqual({ started: true, count: 1 });
    expect(fake.startedOpts).toEqual({ model: "gemini-4-neon", effort: "high" });
  });

  it("keeps Custom available when the legacy flag disables the General watermark tab", async ({ onTestFinished }) => {
    const dir: string = mkdtempSync(join(tmpdir(), "aip-wm-off-"));
    onTestFinished(() => acp.safeRm(dir));
    writeFileSync(join(dir, ".env"), "FEATURE_WATERMARK_REMOVAL=false\n");
    const features: { watermarkGeneralTab: boolean } = loadConfig({ AI_PERSONA_ROOT: dir }).features;
    expect(
      loadConfig({ AI_PERSONA_ROOT: dir, FEATURE_WATERMARK_GENERAL_TAB: "true" }).features.watermarkGeneralTab,
    ).toBe(true);
    const cfg: {
      features: { watermarkGeneralTab: boolean };
      root: string;
      dataDir: string;
      port: number;
      localJobs: boolean;
      meta: { token: string; igUserId: string; pageId: string; version: string };
      socialOAuth: ReturnType<typeof testConfig>["socialOAuth"];
      gemini: {
        apiKey: string;
        baseUrl?: string;
        gatewayToken?: string;
        textModels: string[];
        limits: Record<string, { rpm: number; rpd: number }>;
      };
      antigravity: { apiKey: string };
      trends: {
        accountPage: number;
        hashtagPage: number;
        accountEveryHours: number;
        hashtagEveryHours: number;
        accountPriority: number;
      };
      publicMediaBaseUrl: string | null;
      buildCommit: string | null;
      appSecret: string;
    } = { ...testConfig(dir), features };
    const rt: import("../../src/app/runtime").Runtime = await localRuntime(cfg, ":memory:");
    const c: ReturnType<typeof buildContainer> = buildContainer(cfg, rt);
    expect(c.watermark?.generalAvailable).toBe(false);
    expect(c.watermark?.customAvailable).toBe(true);
    await c.tuningService.load();
    await c.authService.setAccount("owner@example.com", "correct horse");
    const appOff: import("hono").Hono = makeApp(c);
    const login: Response = await appOff.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    const ck: string | undefined = login.headers.get("set-cookie")!.split(";")[0];
    expect((await appOff.request("/api/watermark/status", { headers: { cookie: ck } })).status).toBe(404);
    expect((await appOff.request("/api/watermark/account", { headers: { cookie: ck } })).status).toBe(404);
    const custom: Response = await appOff.request("/api/watermark/custom/status", { headers: { cookie: ck } });
    expect(custom.status).toBe(200);
    expect(await custom.json()).toMatchObject({ supported: true, items: [] });
    const st: import("../../src/modules/shared/domain/valueobject/json-value").JsonObject = await readJson(
      await appOff.request("/api/status", { headers: { cookie: ck } }),
    );
    expect(st.features).toEqual({ watermarkGeneralTab: false, watermarkCustomAvailable: true });
  });

  it("defaults to OAuth and blocks api-key mode when ANTIGRAVITY_API_KEY is empty", async () => {
    const dir: string = mkdtempSync(join(tmpdir(), "aip-wm-nokey-"));
    const runner: LocalWatermarkRunner = new LocalWatermarkRunner(dir, "");
    const st: AntigravityAccountStatus = await runner.setAuthMode("api-key");
    expect(st.supported).toBe(true);
    expect(st.authMode).toBe("api-key");
    expect(st.apiKeySet).toBe(false);
    expect(st.authenticated).toBe(false);
    expect(st.available).toBe(false);
    expect(st.blocked).toMatch(/ANTIGRAVITY_API_KEY/);
  });

  it("matches valid probe/repair node commands across quotes while blocking shell chaining", () => {
    const dir: string = mkdtempSync(join(tmpdir(), "aip-wm-cmd-"));
    const script: string = join(dir, "studio_write_probe.mjs");
    writeFileSync(script, "console.log('ok')", "utf8");
    const nodeExe: string = process.execPath;
    const expected: string = `${nodeExe} '${script}'`;
    expect(matchesNodeScript(expected, expected, nodeExe, dir, "studio_write_probe.mjs")).toBe(true);
    expect(matchesNodeScript(`node "${script}"`, expected, nodeExe, dir, "studio_write_probe.mjs")).toBe(true);
    expect(
      matchesNodeScript(`node studio_write_probe.mjs`, expected, nodeExe, dir, "studio_write_probe.mjs", dir),
    ).toBe(true);
    expect(matchesNodeScript(`node "${script}" ; whoami`, expected, nodeExe, dir, "studio_write_probe.mjs")).toBe(
      false,
    );
    expect(matchesNodeScript(`node -e "process.exit(0)"`, expected, nodeExe, dir, "studio_write_probe.mjs")).toBe(
      false,
    );
    expect(matchesNodeScript(expected, `${nodeExe} '${join(dir, "repair.mjs")}'`, nodeExe, dir, "repair.mjs")).toBe(
      false,
    );
  });
});

it("stops and retries items individually while the rest of the batch continues", async ({ onTestFinished }) => {
  const png: Buffer<ArrayBuffer> = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
    "base64",
  );
  const root: string = mkdtempSync(join(tmpdir(), "aip-wm-stop-"));
  const runner: LocalWatermarkRunner = new LocalWatermarkRunner(
    root,
    "",
    undefined,
    "general",
    undefined,
    skipStaticScripts,
  );
  const first: WatermarkItemView = await runner.uploadFile("first.png", png);
  const second: WatermarkItemView = await runner.uploadFile("second.png", png);
  const third: WatermarkItemView = await runner.uploadFile("third.png", png);
  const run: import("vitest").Mock<typeof acp.runAntigravityRemoval> = vi.spyOn(acp, "runAntigravityRemoval");
  onTestFinished(() => {
    run.mockRestore();
    acp.safeRm(root);
  });
  const complete: ({ outputPath }: { outputPath: string }) => Promise<void> = async ({
    outputPath,
  }: {
    outputPath: string;
  }) => {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, png);
  };
  run.mockImplementationOnce(
    ({ signal }) =>
      new Promise<void>((resolve) => {
        signal?.addEventListener("abort", () => resolve(), { once: true });
      }),
  );
  run.mockImplementationOnce(complete);

  await runner.start({ model: "test-model" });
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  expect(await runner.stop(second.id)).toEqual({ stopping: true });
  expect((await runner.status()).items.map((item) => item.status)).toEqual(["running", "cancelled", "queued"]);
  expect(await runner.stop(first.id)).toEqual({ stopping: true });
  await vi.waitFor(async () => {
    const status: WatermarkStatusView = await runner.status();
    expect(status.running).toBe(false);
    expect(status.items.map((item) => item.status)).toEqual(["cancelled", "cancelled", "completed"]);
  });
  expect(run).toHaveBeenCalledTimes(2);
  expect(await runner.stop(third.id)).toEqual({ stopping: false });

  let finishFirstRetry!: () => void;
  const firstRetry: Promise<void> = new Promise<void>((resolve) => {
    finishFirstRetry = resolve;
  });
  run.mockImplementationOnce(async (opts) => {
    await firstRetry;
    await complete(opts);
  });
  run.mockImplementationOnce(complete);

  const retry: { model: string; effort: string } = { model: "retry-model", effort: "high" };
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
    const status: WatermarkStatusView = await runner.status();
    expect(status.running).toBe(false);
    expect(status.items.map((item) => item.status)).toEqual(["completed", "completed", "completed"]);
  });
  expect(run).toHaveBeenCalledTimes(4);
  expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ model: "retry-model", effort: "high" }));
});

it("starts only ready, failed, and stopped items in list order and preserves done items", async ({
  onTestFinished,
}) => {
  const png: Buffer<ArrayBuffer> = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
    "base64",
  );
  const root: string = mkdtempSync(join(tmpdir(), "aip-wm-queue-"));
  const runner: LocalWatermarkRunner = new LocalWatermarkRunner(
    root,
    "",
    undefined,
    "general",
    undefined,
    skipStaticScripts,
  );
  const completeRepair: ({ outputPath }: { outputPath: string }) => Promise<void> = async ({
    outputPath,
  }: {
    outputPath: string;
  }) => {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, png);
  };
  const run: import("vitest").Mock<typeof acp.runAntigravityRemoval> = vi
    .spyOn(acp, "runAntigravityRemoval")
    .mockImplementation(completeRepair);
  onTestFinished(() => {
    run.mockRestore();
    acp.safeRm(root);
  });

  await runner.uploadFile("done.png", png);
  await runner.uploadFile("failed.png", png);
  const stopped: WatermarkItemView = await runner.uploadFile("stopped.png", png);
  run.mockImplementationOnce(completeRepair);
  run.mockRejectedValueOnce(new Error("Simulated repair failure"));
  run.mockImplementationOnce(
    ({ signal }) =>
      new Promise<void>((resolve) => {
        signal?.addEventListener("abort", () => resolve(), { once: true });
      }),
  );

  const options: { model: string } = { model: "test-model" };
  await runner.start(options);
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
  expect((await runner.status()).activeItemId).toBe(stopped.id);
  await runner.stop(stopped.id);
  await vi.waitFor(async () => expect((await runner.status()).running).toBe(false));
  await runner.uploadFile("ready.png", png);
  const before: WatermarkItemView[] = (await runner.status()).items;
  expect(before.map((item) => item.status)).toEqual(["completed", "failed", "cancelled", "ready"]);

  run.mockClear();
  expect(await runner.start(options)).toEqual({ started: true, count: 3 });
  await vi.waitFor(async () => expect((await runner.status()).running).toBe(false));
  expect(run.mock.calls.map(([item]) => basename(item.sourcePath))).toEqual(["failed.png", "stopped.png", "ready.png"]);
  expect((await runner.status()).items[0]).toEqual(before[0]);
  await expect(runner.start(options)).rejects.toThrow("No ready, failed, or stopped media");
});

it("accepts and processes image uploads in custom watermark mode with matching image extension", async ({
  onTestFinished,
}) => {
  const png: Buffer<ArrayBuffer> = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
    "base64",
  );
  const root: string = mkdtempSync(join(tmpdir(), "aip-wm-custom-img-"));
  const runner: LocalWatermarkRunner = new LocalWatermarkRunner(root, "", fetch, "custom");
  const runScript: import("vitest").Mock<typeof customRunner.runCustomWatermarkScript> = vi
    .spyOn(customRunner, "runCustomWatermarkScript")
    .mockImplementation(async ({ outputPath }) => {
      expect(outputPath.endsWith(".png")).toBe(true);
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, png);
    });
  onTestFinished(() => {
    runScript.mockRestore();
    acp.safeRm(root);
  });

  const uploaded: WatermarkItemView = await runner.uploadFile("Woman_walking_in_gym_19a8e90b.png", png);
  expect(uploaded.media.kind).toBe("image");
  expect(uploaded.media.mime).toBe("image/png");

  await runner.start({ scriptId: "01" });
  await vi.waitFor(async () => expect((await runner.status()).running).toBe(false));
  const [done]: WatermarkItemView[] = (await runner.status()).items;
  expect(done!.status).toBe("completed");
  expect(done!.result).toMatchObject({
    name: "Woman_walking_in_gym_19a8e90b_clean.png",
    kind: "image",
    mime: "image/png",
  });
  expect(runScript).toHaveBeenCalledOnce();
});

it("records General and Custom image phases in the global logs", async ({ onTestFinished }) => {
  const png: Buffer<ArrayBuffer> = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
    "base64",
  );
  const root: string = mkdtempSync(join(tmpdir(), "aip-wm-global-log-"));
  const save: (path: string) => void = (path: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, png);
  };
  const account: import("vitest").Mock<(forceRefresh?: boolean) => Promise<AntigravityAccountStatus>> = vi
    .spyOn(LocalWatermarkRunner.prototype, "accountStatus")
    .mockImplementation(() => new FakeWatermarkRunner().accountStatus());
  const classify: import("vitest").Mock<typeof customRunner.classifyWatermarkWithScripts> = vi
    .spyOn(customRunner, "classifyWatermarkWithScripts")
    .mockImplementation(skipStaticScripts.classifyFn);
  const exportRepair: import("vitest").Mock<typeof exportScript.autoExportWatermarkScript> = vi
    .spyOn(exportScript, "autoExportWatermarkScript")
    .mockImplementation(skipStaticScripts.exportScriptFn);
  const general: import("vitest").Mock<typeof acp.runAntigravityRemoval> = vi
    .spyOn(acp, "runAntigravityRemoval")
    .mockImplementation(async ({ onPhase, onLog, onOutputReady, outputPath }) => {
      onPhase("Analyzing watermark");
      onLog("PROGRESS 10 Rendering image");
      onLog("PROGRESS 60 Rendering image");
      save(outputPath);
      onOutputReady?.();
    });
  const custom: import("vitest").Mock<typeof customRunner.runCustomWatermarkScript> = vi
    .spyOn(customRunner, "runCustomWatermarkScript")
    .mockImplementation(async ({ onStep }) => {
      onStep("inspect", "Reading image metadata");
      onStep("detect", "Detecting the Gemini watermark");
      throw new Error("Test processor failure");
    });
  onTestFinished(() => {
    account.mockRestore();
    classify.mockRestore();
    exportRepair.mockRestore();
    general.mockRestore();
    custom.mockRestore();
    acp.safeRm(root);
  });

  const cfg: {
    features: { watermarkGeneralTab: boolean };
    root: string;
    dataDir: string;
    port: number;
    localJobs: boolean;
    meta: { token: string; igUserId: string; pageId: string; version: string };
    socialOAuth: ReturnType<typeof testConfig>["socialOAuth"];
    gemini: {
      apiKey: string;
      baseUrl?: string;
      gatewayToken?: string;
      textModels: string[];
      limits: Record<string, { rpm: number; rpd: number }>;
    };
    antigravity: { apiKey: string };
    trends: {
      accountPage: number;
      hashtagPage: number;
      accountEveryHours: number;
      hashtagEveryHours: number;
      accountPriority: number;
    };
    publicMediaBaseUrl: string | null;
    buildCommit: string | null;
    appSecret: string;
  } = { ...testConfig(root), features: { watermarkGeneralTab: true } };
  const rt: import("../../src/app/runtime").Runtime = await localRuntime(cfg, ":memory:");
  const recorded: string[] = [];
  const c: ReturnType<typeof buildContainer> = buildContainer(cfg, {
    ...rt,
    logSinks: [
      {
        write: (entry) => {
          recorded.push(entry.msg);
        },
      },
    ],
  });
  await c.authService.setAccount("owner@example.com", "correct horse");
  const app: import("hono").Hono = makeApp(c);
  const token: string = await c.authService.login("owner@example.com", "correct horse");
  const headers: { cookie: string } = { cookie: `aip_session=${token}` };
  for (const { base, name, options } of [
    { base: "/api/watermark", name: "general.png", options: { model: "gemini-4-neon" } },
    { base: "/api/watermark/custom", name: "custom.png", options: { scriptId: "01" } },
  ]) {
    const upload: Response = await app.request(`${base}/upload`, {
      method: "POST",
      headers: { ...headers, "x-file-name": name },
      body: png,
    });
    expect(upload.status).toBe(200);
    const start: Response = await app.request(`${base}/start`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(options),
    });
    expect(start.status).toBe(200);
    await vi.waitFor(async () => {
      const status: WatermarkStatusView = (await (
        await app.request(`${base}/status`, { headers })
      ).json()) as WatermarkStatusView;
      expect(status.running).toBe(false);
    });
  }
  const generalPhases: string[] = [
    "Ready",
    "Queued",
    "Classifying watermark type",
    "Starting Antigravity session",
    "Preparing image for Antigravity",
    "Analyzing watermark",
    "Rendering image",
    "Finalizing output and clearing Antigravity context",
    "Complete",
  ];
  const customPhases: string[] = [
    "Ready",
    "Queued",
    "Starting Gemini watermark script",
    "Reading image metadata",
    "Detecting the Gemini watermark",
    "Needs attention",
  ];
  expect(recorded.filter((msg) => msg.startsWith("Watermark "))).toEqual([
    ...generalPhases.map((phase) => `Watermark General · general.png · ${phase}`),
    ...customPhases.map((phase) => `Watermark Custom · custom.png · ${phase}`),
  ]);
  await c.log.flush?.();
  const logs: { msg: string }[] = (await (await app.request("/api/logs?level=all", { headers })).json()) as Array<{
    msg: string;
  }>;
  expect(logs.map((row) => row.msg).sort()).toEqual(recorded.toSorted());
  const problems: object[] = await readJson<object[]>(await app.request("/api/logs", { headers }));
  expect(problems).toMatchObject([
    { level: "error", data: { mode: "custom", status: "failed", phase: "Needs attention" } },
  ]);
});

describe("watermark API routes", () => {
  const root: string = mkdtempSync(join(tmpdir(), "aip-wm-"));
  const fake: FakeWatermarkRunner = new FakeWatermarkRunner();
  const custom: FakeWatermarkRunner = new FakeWatermarkRunner();
  let raw: ReturnType<typeof makeApp>;
  let cookie: string = "";
  const app: { request: (path: string, init?: RequestInit) => Response | Promise<Response> } = {
    request: (path: string, init: RequestInit = {}) =>
      raw.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } }),
  };

  beforeAll(async () => {
    const cfg: {
      features: { watermarkGeneralTab: boolean };
      root: string;
      dataDir: string;
      port: number;
      localJobs: boolean;
      meta: { token: string; igUserId: string; pageId: string; version: string };
      socialOAuth: ReturnType<typeof testConfig>["socialOAuth"];
      gemini: {
        apiKey: string;
        baseUrl?: string;
        gatewayToken?: string;
        textModels: string[];
        limits: Record<string, { rpm: number; rpd: number }>;
      };
      antigravity: { apiKey: string };
      trends: {
        accountPage: number;
        hashtagPage: number;
        accountEveryHours: number;
        hashtagEveryHours: number;
        accountPriority: number;
      };
      publicMediaBaseUrl: string | null;
      buildCommit: string | null;
      appSecret: string;
    } = { ...testConfig(root), features: { watermarkGeneralTab: true } };
    const rt: {
      watermark: () => import("../../src/app/watermark-feature").WatermarkFeature;
      name: "local" | "cloudflare";
      database: import("../../src/modules/shared/infra/persistence/model/database").Database;
      media: import("../../src/modules/shared/domain/port/media-store").MediaStore;
      mediaMaxAgeDays: number | null;
      logSinks: import("../../src/modules/shared/infra/logging/model/log-sink").LogSink[];
      passwordRounds: number;
    } = { ...(await localRuntime(cfg, ":memory:")), watermark: () => createWatermarkFeature(fake, "", custom) };
    const c: ReturnType<typeof buildContainer> = buildContainer(cfg, rt);
    await c.tuningService.load();
    raw = makeApp(c);
    await c.authService.setAccount("owner@example.com", "correct horse");
    const res: Response = await raw.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
  });

  it("requires login for all /api/watermark endpoints", async () => {
    expect((await raw.request("/api/watermark/status")).status).toBe(401);
    expect((await raw.request("/api/watermark/account")).status).toBe(401);
    expect((await raw.request("/api/watermark/custom/status")).status).toBe(401);
  });

  it("routes the Custom queue to an allowlisted script without requesting an Antigravity account", async ({
    onTestFinished,
  }) => {
    const accountStatus: import("vitest").Mock<() => Promise<AntigravityAccountStatus>> = vi.spyOn(
      custom,
      "accountStatus",
    );
    onTestFinished(() => accountStatus.mockRestore());
    const base: "/api/watermark/custom" = "/api/watermark/custom";
    const upload: Response = await app.request(`${base}/upload`, {
      method: "POST",
      headers: { "x-file-name": "flow.mp4", "content-type": "application/octet-stream" },
      body: new Uint8Array([1, 2, 3, 4]),
    });
    expect(upload.status).toBe(200);
    const item: WatermarkItemView = (await upload.json()) as WatermarkItemView;
    expect((await readJson(await app.request(`${base}/status`))).items).toEqual([item]);
    const generalStatus: WatermarkStatusView = await readJson<WatermarkStatusView>(
      await app.request("/api/watermark/status"),
    );
    expect(generalStatus.items.some((entry: WatermarkItemView) => entry.media.name === "flow.mp4")).toBe(false);

    const start: (scriptId: string, scriptVersion?: number) => Response | Promise<Response> = (
      scriptId: string,
      scriptVersion?: number,
    ) =>
      app.request(`${base}/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scriptId, scriptVersion }),
      });
    expect((await start("../../other-script.mjs")).status).toBe(400);
    expect((await start("01", 99)).status).toBe(400);
    expect(custom.startedOpts).toBeNull();
    expect((await start("01")).status).toBe(200);
    expect(custom.startedOpts).toEqual({ scriptId: "01" });
    expect((await start("01", 2)).status).toBe(200);
    expect(custom.startedOpts).toEqual({ scriptId: "01", scriptVersion: 2 });
    expect(accountStatus).not.toHaveBeenCalled();
    expect((await app.request(`${base}/media/${item.id}/before`)).status).toBe(200);
  });

  it("supports combined upload+URL queue, thumbs, reorder, remove, per-item logs, auth, and range preview", async () => {
    const acc: AntigravityAccountStatus = await readJson<AntigravityAccountStatus>(
      await app.request("/api/watermark/account"),
    );
    expect(acc.models[0]?.id).toBe("gemini-4-neon");

    const up: Response = await app.request("/api/watermark/upload", {
      method: "POST",
      headers: { "x-file-name": encodeURIComponent("sample.png"), "content-type": "application/octet-stream" },
      body: new Uint8Array([1, 2, 3, 4]),
    });
    expect(up.status).toBe(200);
    const item1: WatermarkItemView = (await up.json()) as WatermarkItemView;
    expect(item1.media.kind).toBe("image");

    const fromUrl: Response = await app.request("/api/watermark/url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    });
    expect(fromUrl.status).toBe(200);
    const item2: WatermarkItemView = (await fromUrl.json()) as WatermarkItemView;
    expect(item2.media.sourceUrl).toContain("youtube.com");

    // Thumbnail endpoint works for items in queue
    const thumb: Response = await app.request(`/api/watermark/items/${item2.id}/thumb`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("content-type")).toBe("image/jpeg");

    // Per-item log switching
    const st2: WatermarkStatusView = await readJson<WatermarkStatusView>(
      await app.request(`/api/watermark/status?item=${item2.id}`),
    );
    expect(st2.items.map((x: WatermarkItemView) => x.id)).toEqual([item1.id, item2.id]);
    expect(st2.logsItemId).toBe(item2.id);
    expect(st2.logs[0]).toContain("youtube.com");

    // Reorder items
    const reordered: Response = await app.request("/api/watermark/reorder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [item2.id, item1.id] }),
    });
    expect(reordered.status).toBe(200);
    expect(((await reordered.json()) as WatermarkItemView[]).map((x) => x.id)).toEqual([item2.id, item1.id]);

    // Start & range media preview
    const start: Response = await app.request("/api/watermark/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gemini-4-neon", effort: "high" }),
    });
    expect(start.status).toBe(200);
    expect((await readJson(start)).count).toBe(2);

    const stopItem: Response = await app.request(`/api/watermark/items/${item2.id}/stop`, { method: "POST" });
    expect(stopItem.status).toBe(200);
    expect(fake.stoppedItemId).toBe(item2.id);
    expect(fake.stopped).toBe(false);

    const retry: Response = await app.request(`/api/watermark/items/${item2.id}/retry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gemini-4-neon" }),
    });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ started: true, count: 1 });
    expect(fake.startedItemId).toBe(item2.id);

    const partial: Response = await app.request(`/api/watermark/media/${item1.id}/after`, {
      headers: { range: "bytes=2-5" },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await partial.text()).toBe("2345");

    const dl: Response = await app.request(`/api/watermark/media/${item1.id}/after?download=1`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toContain("attachment");

    // Remove item
    const del: Response = await app.request(`/api/watermark/items/${item1.id}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect(
      (await readJson<WatermarkStatusView>(await app.request("/api/watermark/status"))).items.map((item) => item.id),
    ).toEqual([item2.id]);

    const stop: Response = await app.request("/api/watermark/stop", { method: "POST" });
    expect(stop.status).toBe(200);
    expect(fake.stopped).toBe(true);

    // Switch between API key and OAuth + in-web login actions
    const toKey: Response = await app.request("/api/watermark/mode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "api-key" }),
    });
    expect(toKey.status).toBe(200);
    expect((await readJson(toKey)).authMode).toBe("api-key");

    const toOAuth: Response = await app.request("/api/watermark/mode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "oauth" }),
    });
    expect(toOAuth.status).toBe(200);
    expect((await readJson(toOAuth)).authMode).toBe("oauth");

    const badMode: Response = await app.request("/api/watermark/mode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "bogus" }),
    });
    expect(badMode.status).toBe(400);

    const oauth: Response = await app.request("/api/watermark/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "authenticate" }),
    });
    expect(oauth.status).toBe(200);
    const badCode: Response = await app.request("/api/watermark/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "submit-code", code: "   " }),
    });
    expect(badCode.status).toBe(400);
    const goodCode: Response = await app.request("/api/watermark/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "submit-code", code: "abc123" }),
    });
    expect(goodCode.status).toBe(200);
    const cancel: Response = await app.request("/api/watermark/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    expect(cancel.status).toBe(200);
    expect(fake.authActions).toEqual(["authenticate", "submit-code:abc123", "cancel"]);
  });

  it("spawnBinSync passes arguments directly to the executable across OSes", () => {
    const res: import("node:child_process").SpawnSyncReturns<string> = spawnBinSync(
      process.execPath,
      ["-p", "process.argv[1]", "two words"],
      { encoding: "utf8", shell: true, windowsHide: true },
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("two words");
  });

  it("exposes GET/PATCH /api/watermark/custom/scripts, validates script-decision route", async () => {
    const res: Response = await app.request("/api/watermark/custom/scripts");
    expect(res.status).toBe(200);
    const body: { scripts: Array<{ id: string; name: string; scriptFile: string }> } = (await res.json()) as {
      scripts: Array<{ id: string; name: string; scriptFile: string }>;
    };
    expect(body.scripts.length).toBeGreaterThanOrEqual(1);
    expect(body.scripts[0]).toMatchObject({
      id: "01",
      name: "Gemini",
      scriptFile: "server/src/modules/watermark/scripts/gemini/gemini-v2.mjs",
    });

    const badRename: Response = await app.request("/api/watermark/custom/scripts/01", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });
    expect(badRename.status).toBe(400);

    const badDecision: Response = await app.request("/api/watermark/items/item-1/script-decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "invalid" }),
    });
    expect(badDecision.status).toBe(400);
  });
});

describe("General static-script classification, pause prompt, and auto-export", () => {
  const png1x1: Buffer<ArrayBuffer> = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
    "base64",
  );

  it("pauses when an existing static script matches: Yes uses script and skips AI, No continues AI, Stop cancels", async ({
    onTestFinished,
  }) => {
    const root: string = mkdtempSync(join(tmpdir(), "aip-wm-classify-"));
    const aiSpy: import("vitest").Mock<({ outputPath }: { outputPath: string }) => Promise<{ agentSummary: string }>> =
      vi.fn(async ({ outputPath }: { outputPath: string }) => {
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, png1x1);
        return { agentSummary: "AI repaired image" };
      });
    const scriptSpy: import("vitest").Mock<({ outputPath }: { outputPath: string }) => Promise<void>> = vi.fn(
      async ({ outputPath }: { outputPath: string }) => {
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, png1x1);
      },
    );
    const exportSpy: import("vitest").Mock<() => Promise<{ exported: boolean; reason: string }>> = vi.fn(async () => ({
      exported: false,
      reason: "skipped",
    }));

    const runner: LocalWatermarkRunner = new LocalWatermarkRunner(root, "", fetch, "general", undefined, {
      classifyFn: async () => ({
        script: CUSTOM_WATERMARK_SCRIPTS[0]!,
        message: "Matched Gemini sparkle icon in bottom-right corner.",
      }),
      runScriptFn: scriptSpy,
      generalRepairFn: aiSpy,
      exportScriptFn: exportSpy,
      prepareScriptFn: async () => ({ ok: false, reason: "Not under test" }),
    });
    onTestFinished(() => acp.safeRm(root));

    const itemYes: WatermarkItemView = await runner.uploadFile("yes.png", png1x1);
    const itemNo: WatermarkItemView = await runner.uploadFile("no.png", png1x1);
    const itemStop: WatermarkItemView = await runner.uploadFile("stop.png", png1x1);

    await runner.start({ model: "gemini-4-neon" });

    // Item 1: pauses with pendingScriptMatch -> accept "use-script" -> skips AI!
    await vi.waitFor(async () => {
      const it1: WatermarkItemView | undefined = (await runner.status()).items[0];
      expect(it1?.pendingScriptMatch?.scriptId).toBe("01");
      expect(it1?.pendingScriptMatch?.scriptName).toBe("Gemini");
    });
    expect(aiSpy).not.toHaveBeenCalled();
    await runner.resolveScriptDecision(itemYes.id, "use-script");

    // Item 2: pauses with pendingScriptMatch -> decline "continue-ai" -> runs AI without re-exporting!
    await vi.waitFor(async () => {
      const it2: WatermarkItemView | undefined = (await runner.status()).items[1];
      expect(it2?.pendingScriptMatch?.scriptId).toBe("01");
    });
    expect(scriptSpy).toHaveBeenCalledTimes(1);
    expect(aiSpy).not.toHaveBeenCalled();
    await runner.resolveScriptDecision(itemNo.id, "continue-ai");

    // Item 3: pauses with pendingScriptMatch -> user clicks Stop -> cleanly cancels!
    await vi.waitFor(async () => {
      const it3: WatermarkItemView | undefined = (await runner.status()).items[2];
      expect(it3?.pendingScriptMatch?.scriptId).toBe("01");
    });
    expect(aiSpy).toHaveBeenCalledTimes(1);
    await runner.stop(itemStop.id);

    await vi.waitFor(async () => {
      const st: WatermarkStatusView = await runner.status();
      expect(st.running).toBe(false);
      expect(st.items.map((x) => x.status)).toEqual(["completed", "completed", "cancelled"]);
    });
    expect(scriptSpy).toHaveBeenCalledTimes(1);
    expect(aiSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy).not.toHaveBeenCalled();
    expect((await runner.status()).items[0]?.scriptId).toBe("01");
    expect((await runner.status()).items[1]?.scriptId).toBeUndefined();
  });

  it("auto-exports a working static script after novel General removal and classifies the next queued item with it", async ({
    onTestFinished,
  }) => {
    const ffmpeg: string | null = acp.whichBin("ffmpeg");
    if (!ffmpeg) return;

    const root: string = mkdtempSync(join(tmpdir(), "aip-wm-autoexport-"));
    const fakeRepo: string = join(root, "repo");
    mkdirSync(getScriptsDir(fakeRepo), { recursive: true });
    // Seed empty manifest so item 1 has no matching static scripts yet.
    writeFileSync(join(getScriptsDir(fakeRepo), "watermark-scripts.json"), "[]\n", "utf8");
    onTestFinished(() => acp.safeRm(root));

    // Synthesize a clean 320x240 image and a watermarked copy with a bright translucent "Veo" block in the bottom-right corner.
    const cleanImg: string = join(root, "clean.png");
    const watermarkedImg: string = join(root, "watermarked.png");
    const rClean: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#2a3a52:s=320x240:d=1",
        "-vf",
        "drawbox=x=20:y=20:w=120:h=80:color=#4f6d8c@0.8:t=fill",
        "-frames:v",
        "1",
        "-update",
        "1",
        cleanImg,
      ],
      { windowsHide: true },
    );
    expect(rClean.status).toBe(0);

    const rWm: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-i",
        cleanImg,
        "-vf",
        "drawbox=x=236:y=204:w=64:h=22:color=white@0.42:t=fill,drawbox=x=244:y=210:w=48:h=10:color=white@0.25:t=fill",
        "-frames:v",
        "1",
        "-update",
        "1",
        watermarkedImg,
      ],
      { windowsHide: true },
    );
    expect(rWm.status).toBe(0);

    const cleanBytes: NonSharedBuffer = readFileSync(cleanImg);
    const wmBytes: NonSharedBuffer = readFileSync(watermarkedImg);

    const aiSpy: import("vitest").Mock<({ outputPath }: { outputPath: string }) => Promise<{ agentSummary: string }>> =
      vi.fn(async ({ outputPath }: { outputPath: string }) => {
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, cleanBytes);
        return { agentSummary: "Removed the translucent Veo watermark in the bottom-right corner." };
      });

    const runner: LocalWatermarkRunner = new LocalWatermarkRunner(join(root, "data"), "", fetch, "general", undefined, {
      repoRoot: fakeRepo,
      generalRepairFn: aiSpy,
    });

    const first: WatermarkItemView = await runner.uploadFile("clip1.png", wmBytes);
    const second: WatermarkItemView = await runner.uploadFile("clip2.png", wmBytes);

    await runner.start({ model: "gemini-4-neon" });

    // Item 1 runs AI -> auto-exports Veo static script -> Item 2 immediately matches it and pauses!
    await vi.waitFor(
      async () => {
        const st: WatermarkStatusView = await runner.status();
        expect(st.items[0]?.status).toBe("completed");
        expect(st.items[0]?.exportedScript?.name).toBe("Veo");
        expect(st.items[1]?.pendingScriptMatch?.scriptName).toBe("Veo");
      },
      { timeout: 25_000 },
    );

    const scriptsAfterFirst: import("../../src/modules/watermark/domain/custom-scripts").CustomWatermarkScript[] =
      listCustomWatermarkScripts(fakeRepo);
    expect(scriptsAfterFirst.some((s) => s.name === "Veo" && s.source === "exported")).toBe(true);
    expect(aiSpy).toHaveBeenCalledTimes(1);

    // Accept the auto-exported static script for Item 2 -> runs real generated .mjs script, zero AI call!
    await runner.resolveScriptDecision(second.id, "use-script");

    await vi.waitFor(
      async () => {
        const st: WatermarkStatusView = await runner.status();
        expect(st.running).toBe(false);
        expect(st.items[1]?.status).toBe("completed");
        expect(st.items[1]?.scriptId).toBe(first.id ? st.items[0]?.exportedScript?.id : undefined);
      },
      { timeout: 25_000 },
    );

    // AI was NEVER called for Item 2!
    expect(aiSpy).toHaveBeenCalledTimes(1);

    // Verify Custom tab runner sharing the same repoRoot immediately sees and can run the exported script too!
    const customRunnerInst: LocalWatermarkRunner = new LocalWatermarkRunner(
      join(root, "data"),
      "",
      fetch,
      "custom",
      undefined,
      {
        repoRoot: fakeRepo,
      },
    );
    const customScripts: import("../../src/modules/watermark/domain/custom-scripts").CustomWatermarkScript[] =
      await customRunnerInst.listScripts();
    expect(customScripts.map((s) => s.name)).toContain("Veo");
  }, 45_000);

  it("adds a version after AI repair, preserves the legacy script, and can run it in Custom", async ({
    onTestFinished,
  }) => {
    const root: string = mkdtempSync(join(tmpdir(), "aip-wm-version-"));
    const fakeRepo: string = join(root, "repo");
    const scriptsDir: string = getScriptsDir(fakeRepo);
    mkdirSync(scriptsDir, { recursive: true });
    const oldScriptFile: "server/src/modules/watermark/scripts/remove-watermark-02-veo.mjs" =
      "server/src/modules/watermark/scripts/remove-watermark-02-veo.mjs";
    const oldScriptAbs: string = join(fakeRepo, oldScriptFile);
    const oldScriptSource: string = [
      'import { copyFileSync } from "node:fs";',
      "copyFileSync(process.argv[2], process.argv[3]);",
      'console.log(JSON.stringify({ status: "cleaned" }));',
    ].join("\n");
    writeFileSync(oldScriptAbs, oldScriptSource, "utf8");
    writeFileSync(
      join(scriptsDir, "watermark-scripts.json"),
      JSON.stringify(
        [
          {
            id: "02",
            name: "Veo",
            scriptFile: oldScriptFile,
            source: "exported",
            description: "Initial v1 Veo script",
            createdAt: "2026-12-13T00:00:00.000Z",
            logCollapses: CUSTOM_WATERMARK_SCRIPTS[0]!.logCollapses,
          },
        ],
        null,
        2,
      ),
      "utf8",
    );
    onTestFinished(() => acp.safeRm(root));

    const newScriptSource: "// new AI-calibrated version 2\n" = "// new AI-calibrated version 2\n";
    const runner: LocalWatermarkRunner = new LocalWatermarkRunner(join(root, "data"), "", fetch, "general", undefined, {
      repoRoot: fakeRepo,
      classifyFn: async () => ({
        script: listCustomWatermarkScripts(fakeRepo)[0]!,
        message: "Matched existing Veo v1 script.",
      }),
      generalRepairFn: async ({ outputPath }) => {
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, png1x1);
        return { agentSummary: "Removed Veo watermark with updated AI pass." };
      },
      prepareScriptFn: async () => ({
        ok: true,
        name: "Veo",
        description: "Updated v2 Veo script from AI removal",
        scriptSource: newScriptSource,
      }),
    });

    const item: WatermarkItemView = await runner.uploadFile("veo-clip.png", png1x1);
    await runner.start({ model: "gemini-4-neon" });

    // Wait for pause prompt and decline static script -> continue with AI
    await vi.waitFor(async () => {
      const st: WatermarkStatusView = await runner.status();
      expect(st.items[0]?.pendingScriptMatch?.scriptId).toBe("02");
    });
    await runner.resolveScriptDecision(item.id, "continue-ai");

    // The verified version is ready for the user to save.
    await vi.waitFor(async () => {
      const st: WatermarkStatusView = await runner.status();
      expect(st.running).toBe(false);
      expect(st.items[0]?.status).toBe("completed");
      expect(st.items[0]?.versionUpdate).toMatchObject({
        scriptId: "02",
        scriptName: "Veo",
        scriptFile: oldScriptFile,
        ready: true,
        saved: false,
      });
    });
    expect(readFileSync(oldScriptAbs, "utf8")).toBe(oldScriptSource);

    const newScriptFile: "server/src/modules/watermark/scripts/veo/veo-v2.mjs" =
      "server/src/modules/watermark/scripts/veo/veo-v2.mjs";
    const savedView: WatermarkItemView = await runner.updateWatermarkScriptVersion(item.id);
    expect(savedView.versionUpdate).toMatchObject({
      scriptId: "02",
      scriptName: "Veo",
      scriptFile: newScriptFile,
      ready: true,
      saved: true,
      version: 2,
    });
    expect(readFileSync(oldScriptAbs, "utf8")).toBe(oldScriptSource);
    expect(readFileSync(join(fakeRepo, newScriptFile), "utf8")).toBe(newScriptSource);

    const updatedManifest: import("../../src/modules/watermark/domain/custom-scripts").CustomWatermarkScript[] =
      listCustomWatermarkScripts(fakeRepo);
    expect(updatedManifest).toHaveLength(1);
    expect(updatedManifest[0]).toMatchObject({
      id: "02",
      name: "Veo",
      scriptFile: newScriptFile,
      version: 2,
      versions: [
        { version: 2, scriptFile: newScriptFile },
        { version: 1, scriptFile: oldScriptFile },
      ],
      description: "Updated v2 Veo script from AI removal",
    });
    expect(typeof updatedManifest[0]?.updatedAt).toBe("string");

    expect((await runner.updateWatermarkScriptVersion(item.id)).versionUpdate).toEqual(savedView.versionUpdate);

    const renamed: import("../../src/modules/watermark/domain/custom-scripts").CustomWatermarkScript =
      await runner.renameScript("02", "Veo Lite");
    expect(renamed.name).toBe("Veo Lite");
    expect(renamed.scriptFile).toBe(newScriptFile);
    expect(readFileSync(oldScriptAbs, "utf8")).toBe(oldScriptSource);
    expect(renamed.logCollapses.find((s) => s.id === "detect")?.title).toBe("Detect Veo Lite watermark");
    expect(listCustomWatermarkScripts(fakeRepo)[0]?.name).toBe("Veo Lite");
    await expect(runner.renameScript("02", "   ")).rejects.toThrow("Enter a watermark type name");
    await expect(runner.renameScript("99", "Other")).rejects.toThrow("not found");

    const custom: LocalWatermarkRunner = new LocalWatermarkRunner(join(root, "data"), "", fetch, "custom", undefined, {
      repoRoot: fakeRepo,
    });
    const previous: WatermarkItemView = await custom.uploadFile("old-version.png", png1x1);
    await custom.start({ scriptId: "02" });
    await vi.waitFor(async () => {
      const status: WatermarkStatusView = await custom.status(previous.id);
      expect(status.items[0]).toMatchObject({ scriptVersion: 2, status: "failed" });
    });
    await custom.start({ scriptId: "02", scriptVersion: 1 });
    await vi.waitFor(async () => {
      const status: WatermarkStatusView = await custom.status(previous.id);
      expect(status.items[0]).toMatchObject({ scriptId: "02", scriptVersion: 1, status: "completed" });
    });

    // Verify HTTP PATCH /api/watermark/custom/scripts/:scriptId end-to-end with LocalWatermarkRunner
    const cfg: {
      features: { watermarkGeneralTab: boolean };
      root: string;
      dataDir: string;
      port: number;
      localJobs: boolean;
      meta: { token: string; igUserId: string; pageId: string; version: string };
      socialOAuth: ReturnType<typeof testConfig>["socialOAuth"];
      gemini: {
        apiKey: string;
        baseUrl?: string;
        gatewayToken?: string;
        textModels: string[];
        limits: Record<string, { rpm: number; rpd: number }>;
      };
      antigravity: { apiKey: string };
      trends: {
        accountPage: number;
        hashtagPage: number;
        accountEveryHours: number;
        hashtagEveryHours: number;
        accountPriority: number;
      };
      publicMediaBaseUrl: string | null;
      buildCommit: string | null;
      appSecret: string;
    } = { ...testConfig(join(root, "http")), features: { watermarkGeneralTab: true } };
    const rt: {
      watermark: () => import("../../src/app/watermark-feature").WatermarkFeature;
      name: "local" | "cloudflare";
      database: import("../../src/modules/shared/infra/persistence/model/database").Database;
      media: import("../../src/modules/shared/domain/port/media-store").MediaStore;
      mediaMaxAgeDays: number | null;
      logSinks: import("../../src/modules/shared/infra/logging/model/log-sink").LogSink[];
      passwordRounds: number;
    } = {
      ...(await localRuntime(cfg, ":memory:")),
      watermark: () =>
        createWatermarkFeature(
          runner,
          "",
          new LocalWatermarkRunner(join(root, "data"), "", fetch, "custom", undefined, { repoRoot: fakeRepo }),
        ),
    };
    const c: ReturnType<typeof buildContainer> = buildContainer(cfg, rt);
    await c.tuningService.load();
    const httpApp: import("hono").Hono = makeApp(c);
    await c.authService.setAccount("owner@example.com", "correct horse");
    const loginRes: Response = await httpApp.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
    });
    const sessionCookie: string | undefined = loginRes.headers.get("set-cookie")!.split(";")[0];
    const versionRes: Response = await httpApp.request(`/api/watermark/items/${item.id}/script-version`, {
      method: "POST",
      headers: { cookie: sessionCookie! },
    });
    expect(versionRes.status).toBe(200);
    expect((await readJson(versionRes)).versionUpdate).toEqual(savedView.versionUpdate);
    const patchRes: Response = await httpApp.request("/api/watermark/custom/scripts/02", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({ name: "Veo" }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody: { script: { id: string; name: string }; scripts: Array<{ id: string; name: string }> } =
      (await patchRes.json()) as { script: { id: string; name: string }; scripts: Array<{ id: string; name: string }> };
    expect(patchBody.script).toMatchObject({ id: "02", name: "Veo" });
    expect(patchBody.scripts[0]).toMatchObject({ id: "02", name: "Veo" });

    // Result section now renders confirmation instead of button
  });

  it("generates distinct full-content scripts per engine (delogo vs unblend vs ai-repair) and passes post-removal self-test", async ({
    onTestFinished,
  }) => {
    const ffmpeg: string | null = acp.whichBin("ffmpeg");
    if (!ffmpeg) return;

    const root: string = mkdtempSync(join(tmpdir(), "aip-wm-fulloverride-"));
    onTestFinished(() => acp.safeRm(root));

    // Synthesize an opaque white watermark (alpha=1.0) so calibration picks delogo (not unblend) and self-test verifies clean removal.
    const cleanImg: string = join(root, "clean.png");
    const opaqueWmImg: string = join(root, "opaque_wm.png");
    expect(
      spawnSync(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "color=c=#334466:s=320x240:d=1",
          "-frames:v",
          "1",
          "-update",
          "1",
          cleanImg,
        ],
        { windowsHide: true },
      ).status,
    ).toBe(0);
    expect(
      spawnSync(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-y",
          "-i",
          cleanImg,
          "-vf",
          "drawbox=x=250:y=206:w=48:h=18:color=white@1.0:t=fill",
          "-frames:v",
          "1",
          "-update",
          "1",
          opaqueWmImg,
        ],
        { windowsHide: true },
      ).status,
    ).toBe(0);

    const { prepareWatermarkScript }: typeof exportScript =
      await import("../../src/modules/watermark/infra/export-script-node");
    const prepared: import("../../src/modules/watermark/infra/model/prepared-watermark-script").PreparedWatermarkScript =
      await prepareWatermarkScript({
        sourcePath: opaqueWmImg,
        cleanPath: cleanImg,
        kind: "image",
        workDir: join(root, "work"),
        nameOverride: "OpaqueTest",
        targetVersion: 4,
      });
    expect(prepared.ok).toBe(true);
    expect(prepared.mode).toBe("delogo");
    expect(prepared.scriptSource).toContain("OpaqueTest (v4)");
    expect(prepared.scriptSource).toContain("delogo=x=");
    expect(prepared.scriptSource).not.toContain("writeGrayPng");
    expect(prepared.scriptSource).not.toContain("alphaMapB64");

    // When preferAiRepair=true (Override flow after declining static script), AI's repair.mjs is embedded as full-content engine.
    const preparedOverride: import("../../src/modules/watermark/infra/model/prepared-watermark-script").PreparedWatermarkScript =
      await prepareWatermarkScript({
        sourcePath: opaqueWmImg,
        cleanPath: cleanImg,
        kind: "image",
        workDir: join(root, "work-override"),
        nameOverride: "OpaqueTest",
        targetVersion: 5,
        preferAiRepair: true,
        repairScript:
          "// custom AI repair\nimport { copyFileSync } from 'node:fs';\ncopyFileSync('source.png', 'candidate.png');\n",
        sourceExt: ".png",
        candidateName: "candidate.png",
      });
    expect(preparedOverride.ok).toBe(true);
    expect(preparedOverride.mode).toBe("ai-repair");
    expect(preparedOverride.scriptSource).toContain("OpaqueTest (v5)");
    expect(preparedOverride.scriptSource).toContain("EMBEDDED_REPAIR_MJS");
    expect(preparedOverride.scriptSource).toContain("// custom AI repair");
  }, 30_000);
});
