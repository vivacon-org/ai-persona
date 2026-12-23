import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quietLog } from "@/modules/shared/domain/port/logger";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";
import type { WatermarkHistoryPage } from "@/modules/watermark/domain/types";
import { safeRm } from "@/modules/watermark/infra/bin";
import { createLocalWatermarkFeature } from "@/modules/watermark/infra/local";
import type { LocalWatermarkRunnerOptions } from "@/modules/watermark/infra/model/local-watermark-runner-options";
import { WatermarkHistoryRepoImpl } from "@/modules/watermark/infra/persistence/watermark-history-repo-impl";
import { LocalWatermarkRunner } from "@/modules/watermark/infra/runner-node";
import { Hono } from "hono";
import { readJson } from "../support/helpers";

const PNG: Buffer = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
  "base64",
);
const DAY = 86_400_000;
type Repair = NonNullable<LocalWatermarkRunnerOptions["generalRepairFn"]>;

describe("watermark list and history", () => {
  let root: string;
  let db: Database;
  let historyRepo: WatermarkHistoryRepoImpl;
  let repair: Repair;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "aip-wm-history-"));
    db = await openNodeSql(":memory:");
    historyRepo = new WatermarkHistoryRepoImpl(db, "owner");
  });
  afterEach(() => safeRm(root));

  const succeed: Repair = async ({ outputPath, onLog }) => {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, PNG);
    onLog("cleaned");
  };
  const fail: Repair = async () => {
    throw new Error("Gemini said no");
  };
  /** A server start: a new runner on the same folder and database. */
  const boot = (): LocalWatermarkRunner =>
    new LocalWatermarkRunner(root, "key", "general", quietLog, {
      historyRepo,
      classifyFn: async () => null,
      exportScriptFn: async () => ({ exported: false }),
      generalRepairFn: (options) => repair(options),
    });
  const run = async (runner: LocalWatermarkRunner): Promise<void> => {
    await runner.start({ model: "m" });
    await vi.waitFor(async () => expect((await runner.status()).running).toBe(false));
  };

  it("keeps the list, its order, files and logs over a restart, and every attempt", async () => {
    const first: LocalWatermarkRunner = boot();
    const a = await first.uploadFile("a.png", PNG);
    const b = await first.uploadFile("b.png", PNG);
    await first.reorderItems([b.id, a.id]);
    repair = fail;
    await run(first);
    repair = succeed;
    await run(first);

    const second: LocalWatermarkRunner = boot();
    const status = await second.status(b.id);
    expect(status.items.map(({ media, status, result }) => [media.name, status, result?.name])).toEqual([
      ["b.png", "completed", "b_clean.png"],
      ["a.png", "completed", "a_clean.png"],
    ]);
    expect(status.logs).toContain("cleaned");
    expect((await second.readMedia(b.id, "after"))?.total).toBe(PNG.length);

    const { attempts, next }: WatermarkHistoryPage = await second.history(null);
    expect(next).toBeNull();
    expect(attempts.map(({ name, status, error }) => [name, status, error]).toSorted()).toEqual([
      ["a.png", "completed", null],
      ["a.png", "failed", "Gemini said no"],
      ["b.png", "completed", null],
      ["b.png", "failed", "Gemini said no"],
    ]);
    const failed = attempts.find(({ status }) => status === "failed")!;
    expect(await second.attemptLogs(failed.id)).toContain("ERROR: Gemini said no");
    expect(await second.attemptLogs("unknown")).toBeNull();
  });

  it("shows an attempt cut off by a restart as stopped, and it can be retried", async () => {
    repair = () => new Promise(() => {});
    const first: LocalWatermarkRunner = boot();
    const item = await first.uploadFile("a.png", PNG);
    await first.start({ model: "m" });
    await vi.waitFor(async () => expect((await historyRepo.history("general", null, 9)).attempts).toHaveLength(1));

    repair = succeed;
    const second: LocalWatermarkRunner = boot();
    expect((await second.status()).items[0]).toMatchObject({
      status: "cancelled",
      error: "The server stopped during this attempt.",
    });
    expect((await second.history(null)).attempts[0]?.finished).not.toBeNull();
    await second.start({ model: "m" }, item.id);
    await vi.waitFor(async () => expect((await second.status()).items[0]?.status).toBe("completed"));
  });

  it("keeps the attempts of a removed item for a year, but not its files", async () => {
    repair = succeed;
    const runner: LocalWatermarkRunner = boot();
    const removed = await runner.uploadFile("removed.png", PNG);
    await runner.uploadFile("kept.png", PNG);
    await run(runner);
    await runner.removeItem(removed.id);
    expect(existsSync(join(root, "watermark", "uploads", removed.id))).toBe(false);
    expect((await boot().status()).items.map(({ media }) => media.name)).toEqual(["kept.png"]);
    const names = async (): Promise<string[]> =>
      (await runner.history(null)).attempts.map(({ name, removed }) => `${name} ${removed}`).toSorted();
    expect(await names()).toEqual(["kept.png false", "removed.png true"]);
    await runner.prune(Date.now() - DAY);
    expect(await names()).toHaveLength(2);
    await runner.prune(Date.now() + DAY);
    expect(await names()).toEqual(["kept.png false"]);
    expect(await db.all("SELECT name FROM watermark_items")).toEqual([{ name: "kept.png" }]);
  });

  it("pages through the history without losing attempts of the same moment, and only of this persona", async () => {
    const media = { name: "a.png", kind: "image", mime: "image/png", bytes: 1 } as const;
    const unknown = { width: null, height: null, durationSec: null };
    const attempt = (id: string, itemId: string) =>
      ({ id, itemId, status: "completed", model: null, scriptId: null, scriptVersion: null, started: 5 }) as const;
    const rest = { finished: 6, phase: "Complete", error: null, result: null, logs: [] };
    const none = { exportedScript: null, versionUpdate: null, versionCandidate: null };
    await historyRepo.addItem("general", "i", { ...media, ...unknown }, 1);
    for (const id of ["1", "2", "3"])
      await historyRepo.saveAttempt("general", { ...attempt(id, "i"), ...rest, ...none }, 6);
    const page: WatermarkHistoryPage = await historyRepo.history("general", null, 2);
    expect([page.attempts.map(({ id }) => id), page.next]).toEqual([["3", "2"], "2"]);
    const last: WatermarkHistoryPage = await historyRepo.history("general", page.next, 2);
    expect([last.attempts.map(({ id }) => id), last.next]).toEqual([["1"], null]);
    expect((await historyRepo.history("custom", null, 9)).attempts).toEqual([]);
    expect((await new WatermarkHistoryRepoImpl(db, "other").history("general", null, 9)).attempts).toEqual([]);
  });

  it("deletes old files that are on no list, and leaves new and unknown folders alone", async () => {
    const folder = (name: string, ageDays: number): string => {
      const path: string = join(root, "watermark", "uploads", name);
      mkdirSync(path, { recursive: true });
      const at: Date = new Date(Date.now() - ageDays * DAY);
      utimesSync(path, at, at);
      return path;
    };
    const paths: string[] = [folder("aaaaaaaaaa", 8), folder("bbbbbbbbbb", 1), folder("my-files", 30)];
    await boot().status();
    expect(paths.map((path) => existsSync(path))).toEqual([false, true, true]);
  });

  it("goes on with the same list when the persona's container is rebuilt", async () => {
    const make = createLocalWatermarkFeature(root, true, db, "owner");
    const app = (): Hono => {
      const hono: Hono = new Hono();
      make(quietLog, "key").mount(hono);
      return hono;
    };
    const headers = { "x-file-name": "a.png", "content-type": "application/octet-stream" };
    await app().request("/api/watermark/custom/upload", { method: "POST", headers, body: new Uint8Array(PNG) });
    const status = await readJson(await app().request("/api/watermark/custom/status"));
    expect(status.items).toHaveLength(1);
    expect(await readJson(await app().request("/api/watermark/custom/history"))).toEqual({ attempts: [], next: null });
  });
});
