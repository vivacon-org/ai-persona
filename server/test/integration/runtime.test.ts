import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ownerCookie, testContainer, testPlatform } from "../support/test-platform";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KVNamespace, R2Bucket, R2Object } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { CleanupService } from "@/modules/studio";
import type { Candidate, CandidateRepo, ResultRepo, PublicationUsage } from "@/modules/studio";
import type { Publication, PublicationRepo } from "@/modules/publishing";
import { KV_MAX_AGE_DAYS, KvMediaStore } from "@/modules/shared/infra/storage/kv-media-store";
import { R2MediaStore } from "@/modules/shared/infra/storage/r2-media-store";
import { AppLogger } from "@/modules/shared/infra/logging/app-logger";
import type { LogEntry } from "@/modules/shared/infra/logging/model/log-entry";
import type { LogSink } from "@/modules/shared/infra/logging/model/log-sink";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { FileSink } from "@/modules/shared/infra/logging/file-sink";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import { CandidateRepoImpl, ResultRepoImpl } from "@/modules/studio";
import { LogRepoImpl, SettingsRepoImpl, type LogRepo } from "@/modules/settings";
import { PublicationRepoImpl } from "@/modules/publishing";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import { makeApp } from "@/app/app";
import { buildContainer, type Container } from "@/app/build";
import { makePlatform, type Platform } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { cloudflareMedia } from "@/worker/runtime";
import { FakeClock, MemoryStore, testConfig } from "../support/helpers";
import type { Hono } from "hono";

const DAY = 86_400_000;
const root: () => string = () => mkdtempSync(join(tmpdir(), "aip-rt-"));
/** Two copies of the app on one database, like Cloudflare running several Workers. */
async function twoCopies(): Promise<{ database: Database; a: Container; b: Container }> {
  const database: Database = await openNodeSql(":memory:");
  const rt: () => Runtime = (): Runtime => ({
    name: "cloudflare",
    database,
    media: new MemoryStore(),
    logSinks: [],
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
    mediaMaxAgeDays: null,
  });
  const a: ReturnType<typeof buildContainer> = testContainer(testConfig(root()), rt());
  const b: ReturnType<typeof buildContainer> = testContainer(testConfig(root()), rt());
  await Promise.all([a.tuningService.load(), b.tuningService.load()]);
  return { database, a, b };
}

describe("runtime: several copies of the app (Cloudflare)", () => {
  it("count failed logins together and lock in every copy", async () => {
    const { a, b }: { database: Database; a: Container; b: Container } = await twoCopies();
    await testPlatform(a).accountService.setOwnerAccount("me@example.com", "right password");
    for (let i: number = 0; i < 3; i++)
      await expect(testPlatform(a).accountService.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    for (let i: number = 0; i < 2; i++)
      await expect(testPlatform(b).accountService.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    await expect(testPlatform(a).accountService.login("me@example.com", "right password")).rejects.toThrow(
      "Too many tries",
    );
  });

  it("see a setting changed in another copy after refresh", async () => {
    const { a, b }: { database: Database; a: Container; b: Container } = await twoCopies();
    await a.tuningService.set("accountPage", "12", []);
    expect(b.config.trends.accountPage).toBe(25);
    await b.tuningService.refresh(0);
    expect(b.config.trends.accountPage).toBe(12);
  });

  it("share the Meta pause at 90%", async () => {
    const { database, b }: { database: Database; a: Container; b: Container } = await twoCopies();
    await new SettingsRepoImpl(database, "owner").set(
      "state.plugin.meta.usage",
      JSON.stringify({ usage: 95, at: Date.now() }),
    );
    const pausedUntil = async (): Promise<number | null | undefined> =>
      (await b.integrations.services()).find((service) => service.id === "meta")?.usage?.pausedUntil;
    expect(await pausedUntil()).toBeNull();
    await b.integrations.sync(true);
    expect(await pausedUntil()).toBeGreaterThan(Date.now());
  });

  it("hash passwords lighter on Cloudflare; the Mac upgrades such a hash at the next login", async () => {
    const { database, a }: { database: Database; a: Container; b: Container } = await twoCopies();
    await testPlatform(a).accountService.setOwnerAccount("me@example.com", "right password");
    const rounds: () => Promise<string | undefined> = async () =>
      String((await database.get("SELECT password_hash FROM users WHERE id = 'u_owner'"))?.password_hash).split("$")[1];
    expect(await rounds()).toBe(String(PASSWORD_ROUNDS.cloudflare));
    const local: Container = testContainer(testConfig(root()), {
      name: "local",
      database,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.local,
      mediaMaxAgeDays: null,
    });
    await testPlatform(local).accountService.login("me@example.com", "right password");
    expect(await rounds()).toBe(String(PASSWORD_ROUNDS.local));
  });
});

describe("logs", () => {
  it("go to every sink; a broken sink does not break the app; the database keeps them for Settings", async () => {
    const database: Database = await openNodeSql(":memory:");
    const repo: LogRepo = new LogRepoImpl(database, "owner");
    const seen: LogEntry[] = [];
    const log: Log = new AppLogger([
      { write: (e) => void seen.push(e) },
      {
        write: () => {
          throw new Error("disk full");
        },
      },
      new DbSink(repo),
    ]);
    log.info("fetched 3 posts");
    log.warn("hashtag failed", { source: "hashtag:ootd" });
    log.error("publish failed");
    await log.flush?.();
    expect(seen.map((e) => e.level)).toEqual(["info", "warn", "error"]);
    expect((await repo.list(0, ["warn", "error"])).map((r) => r.msg)).toEqual(["publish failed", "hashtag failed"]);
    expect((await repo.list(0, ["warn"]))[0]?.data).toEqual({ source: "hashtag:ootd" });
    await repo.prune(Date.now() + 1);
    expect(await repo.list(0, ["info", "warn", "error"])).toEqual([]);
  });

  it("Mac: one file per day, files older than 14 days deleted", () => {
    const dir: string = root();
    writeFileSync(join(dir, "app-2026-11-01.log"), "old");
    writeFileSync(join(dir, "app-2026-12-01.log"), "recent");
    const sink: LogSink = new FileSink(dir);
    sink.write({ at: new Date(2026, 11, 10, 9).getTime(), level: "warn", msg: "Meta usage 80%" });
    expect(readdirSync(dir).sort()).toEqual(["app-2026-12-01.log", "app-2026-12-10.log"]);
    expect(readFileSync(join(dir, "app-2026-12-10.log"), "utf8")).toMatch(/WARN +Meta usage 80%/);
  });

  it("API: /api/health needs no login; /api/logs does, and shows problems unless level=all", async () => {
    const dir: string = root();
    const platform: Platform = await makePlatform(testConfig(dir), ":memory:");
    const app: Hono = makeApp(platform);
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, runtime: "local" });
    expect((await app.request("/api/logs")).status).toBe(401);
    await platform.accountService.setOwnerAccount("me@example.com", "right password");
    const c: Container = await platform.personaContainer("owner");
    const cookie: string | undefined = (
      await app.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "me@example.com", password: "right password" }),
        headers: { "Content-Type": "application/json" },
      })
    ).headers
      .get("set-cookie")!
      .split(";")[0];
    c.log.info("all good");
    c.log.warn("watch out");
    await c.log.flush?.();
    const get: (q: string) => Promise<string[]> = async (q: string) =>
      ((await (await app.request("/api/logs" + q, { headers: { cookie } })).json()) as { msg: string }[]).map(
        (r) => r.msg,
      );
    expect(await get("")).toEqual(["watch out"]);
    expect(await get("?level=all")).toEqual(expect.arrayContaining(["all good", "watch out"]));
    expect(existsSync(join(dir, "server", "logs"))).toBe(true);
  });
});

describe("cleanup of discarded Flow images", () => {
  it("deletes discarded images after 7 days, unless a post uses them", async () => {
    const database: Database = await openNodeSql(":memory:");
    const clock: FakeClock = new FakeClock();
    const results: ResultRepo = new ResultRepoImpl(database, "owner"),
      ideas: CandidateRepo = new CandidateRepoImpl(database, "owner"),
      pubs: PublicationRepo = new PublicationRepoImpl(database, "owner");
    const store: MemoryStore = new MemoryStore();
    const old: number = clock.now() - 8 * DAY,
      recent: number = clock.now() - DAY;
    await ideas.save({ id: "idea-gone", postId: "p", status: "discarded", createdAt: old } as object as Candidate);
    await ideas.save({ id: "idea", postId: "p", status: "done", createdAt: old } as object as Candidate);
    const add: (
      id: string,
      candidateId: string,
      status: "good" | "discarded" | "pending",
      statusAt: number,
    ) => Promise<void> = async (
      id: string,
      candidateId: string,
      status: "good" | "discarded" | "pending",
      statusAt: number,
    ) => {
      await store.put(`results/${id}.jpg`, new Uint8Array([1]));
      await results.save({
        id,
        candidateId,
        file: `results/${id}.jpg`,
        status,
        createdAt: old,
        mediaIndex: null,
        statusAt,
      });
    };
    await add("old-discarded", "idea", "discarded", old);
    await add("new-discarded", "idea", "discarded", recent);
    await add("good", "idea", "good", old);
    await add("used", "idea", "discarded", old);
    await add("of-gone-idea", "idea-gone", "pending", old);
    await pubs.save({
      id: "pub",
      resultIds: ["used"],
      status: "draft",
      createdAt: old,
      version: 0,
    } as object as Publication);
    const usage: PublicationUsage = {
      usedResultIds: () => pubs.assetIds(),
      pendingResultIds: () => pubs.assetIds({ notStatus: "published" }),
    };
    const n: number = await new CleanupService(results, ideas, usage, store, clock).discardedImages();
    expect(n).toBe(2);
    expect((await results.list()).map((r) => r.id).sort()).toEqual(["good", "new-discarded", "used"]);
    expect([...store.files.keys()].sort()).toEqual([
      "results/good.jpg",
      "results/new-discarded.jpg",
      "results/used.jpg",
    ]);
  });
});

describe("stale images (KV: images live a few days)", () => {
  it("deletes every image older than the limit, file and row, unless an unpublished post needs it", async () => {
    const database: Database = await openNodeSql(":memory:");
    const clock: FakeClock = new FakeClock();
    const results: ResultRepo = new ResultRepoImpl(database, "owner"),
      ideas: CandidateRepo = new CandidateRepoImpl(database, "owner"),
      pubs: PublicationRepo = new PublicationRepoImpl(database, "owner");
    const store: MemoryStore = new MemoryStore();
    const old: number = clock.now() - 6 * DAY,
      recent: number = clock.now() - 4 * DAY;
    const add: (id: string, createdAt: number, status?: "good" | "discarded" | "pending") => Promise<void> = async (
      id: string,
      createdAt: number,
      status: "good" | "discarded" | "pending" = "good",
    ) => {
      await store.put(`results/${id}.jpg`, new Uint8Array([1]));
      await results.save({
        id,
        candidateId: "idea",
        file: `results/${id}.jpg`,
        status,
        createdAt,
        mediaIndex: null,
        statusAt: createdAt,
      });
    };
    await add("old-good", old);
    await add("old-pending", old, "pending");
    await add("recent", recent);
    await add("in-published", old);
    await add("in-draft", old);
    await add("in-scheduled", old);
    await add("in-failed", old);
    const pub: (id: string, resultIds: string[], status: Publication["status"]) => Promise<void> = (
      id: string,
      resultIds: string[],
      status: Publication["status"],
    ) => pubs.save({ id, resultIds, status, createdAt: old, version: 0 } as object as Publication);
    await pub("p1", ["in-published"], "published");
    await pub("p2", ["in-draft"], "draft");
    await pub("p3", ["in-scheduled"], "scheduled");
    await pub("p4", ["in-failed"], "failed");
    const usage: PublicationUsage = {
      usedResultIds: () => pubs.assetIds(),
      pendingResultIds: () => pubs.assetIds({ notStatus: "published" }),
    };
    const n: number = await new CleanupService(results, ideas, usage, store, clock).staleImages(5);
    expect(n).toBe(3);
    const kept: string[] = ["in-draft", "in-failed", "in-scheduled", "recent"];
    expect((await results.list()).map((r) => r.id).sort()).toEqual(kept);
    expect([...store.files.keys()].sort()).toEqual(kept.map((id) => `results/${id}.jpg`));
  });

  it("runs hourly only when the runtime says images expire", async () => {
    const database: Database = await openNodeSql(":memory:");
    const results: ResultRepo = new ResultRepoImpl(database, "owner");
    await results.save({
      id: "old",
      candidateId: "idea",
      file: "results/old.jpg",
      status: "good",
      createdAt: Date.now() - 30 * DAY,
      mediaIndex: null,
    });
    const rt: (mediaMaxAgeDays: number | null) => Runtime = (mediaMaxAgeDays: number | null): Runtime => ({
      name: "cloudflare",
      database,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.cloudflare,
      mediaMaxAgeDays,
    });
    await testContainer(testConfig(root()), rt(null)).housekeeping();
    expect(await results.find("old")).not.toBeNull();
    await testContainer(testConfig(root()), rt(5)).housekeeping();
    expect(await results.find("old")).toBeNull();
  });
});

describe("Cloudflare image stores", () => {
  /** A KV namespace in memory, with the calls the Worker makes. */
  const memoryKv: () => { data: Map<string, Uint8Array<ArrayBufferLike>> } & Pick<
    KVNamespace,
    "get" | "put" | "delete" | "list"
  > = () => {
    const data: Map<string, Uint8Array<ArrayBufferLike>> = new Map<string, Uint8Array>();
    return {
      data,
      get: (async (key: string) => {
        const v: Uint8Array<ArrayBufferLike> | undefined = data.get(key);
        return v ? (v.slice().buffer as ArrayBuffer) : null;
      }) as KVNamespace["get"],
      async put(key: string, value: ArrayBuffer | Uint8Array) {
        data.set(key, new Uint8Array(value));
      },
      async delete(key: string) {
        data.delete(key);
      },
      // Pages of two, so callers must follow the cursor.
      list: (async ({ prefix = "" }: { prefix?: string } = {}) => {
        const found: string[] = [...data.keys()].filter((key) => key.startsWith(prefix));
        return { keys: found.slice(0, 2).map((name) => ({ name })), list_complete: found.length <= 2, cursor: "next" };
      }) as unknown as KVNamespace["list"],
    };
  };

  it("KV stores, reads and deletes images; public links only for Flow results", async () => {
    const kv: { data: Map<string, Uint8Array<ArrayBufferLike>> } & Pick<
      KVNamespace,
      "get" | "put" | "delete" | "list"
    > = memoryKv();
    const store: MediaStore = new KvMediaStore(kv, "https://app.test/pub/");
    expect(await store.put("results/a.jpg", new Uint8Array([1, 2, 3]))).toBe("results/a.jpg");
    expect([...(await store.read("results/a.jpg"))]).toEqual([1, 2, 3]);
    expect(store.publicUrl("results/a.jpg")).toBe("https://app.test/pub/results/a.jpg");
    expect(store.publicUrl("refs/x.jpg")).toBeNull();
    await store.remove("results/a.jpg");
    await expect(store.read("results/a.jpg")).rejects.toThrow("File not found");
    await store.remove("results/a.jpg"); // already gone: no error
  });

  it("empties one folder and nothing beside it, page by page (KV and R2)", async () => {
    const files: string[] = ["results/t_a/1", "results/t_a/2", "results/t_a/3", "results/t_a/4", "results/t_a/5"];
    const others: string[] = ["results/t_ab/1", "results/1", "persona/t_a/1"];
    const kv = memoryKv();
    const r2Files: Set<string> = new Set([...files, ...others]);
    const r2 = {
      delete: async (keys: string[]) => keys.forEach((key) => r2Files.delete(key)),
      list: async ({ prefix }: { prefix: string }) => {
        const found: string[] = [...r2Files].filter((key) => key.startsWith(prefix));
        return { objects: found.slice(0, 2).map((key) => ({ key })), truncated: found.length > 2, cursor: "next" };
      },
    } as unknown as R2Bucket;
    const store: KvMediaStore = new KvMediaStore(kv, null);
    for (const key of [...files, ...others]) await store.put(key, new Uint8Array([1]));
    await store.removeFolder("results/t_a");
    await new R2MediaStore(r2, null).removeFolder("results/t_a");
    expect([...kv.data.keys()]).toEqual(others);
    expect([...r2Files]).toEqual(others);
    await store.removeFolder("results/t_a"); // already empty: no error
  });

  it("KV refuses an image over 25 MB instead of failing later", async () => {
    const store: MediaStore = new KvMediaStore(memoryKv(), null);
    await expect(store.put("results/big.jpg", new Uint8Array(KvMediaStore.MAX_BYTES + 1))).rejects.toThrow(/25 MB/);
  });

  it("the Worker uses the store wrangler.jsonc gives it: R2 keeps images, KV keeps them KV_MAX_AGE_DAYS", () => {
    const r2: Pick<R2Bucket, "get" | "put" | "delete" | "list"> = {
      get: async () => null,
      put: async () => ({}) as R2Object,
      delete: async () => undefined,
      list: async () => ({ objects: [], delimitedPrefixes: [], truncated: false }),
    };
    expect(cloudflareMedia({ MEDIA: r2 }, null)).toMatchObject({ media: expect.any(R2MediaStore), maxAgeDays: null });
    expect(cloudflareMedia({ MEDIA_KV: memoryKv() }, null)).toMatchObject({
      media: expect.any(KvMediaStore),
      maxAgeDays: KV_MAX_AGE_DAYS,
    });
    expect(KV_MAX_AGE_DAYS).toBe(5);
    expect(() => cloudflareMedia({}, null)).toThrow(/No image store/);
  });
});

describe("request timing (Cloudflare Workers Logs)", () => {
  it("the app tells the matched route pattern, so timings group by route and not by id", async () => {
    const database: Database = await openNodeSql(":memory:");
    const c: ReturnType<typeof buildContainer> = testContainer(testConfig(root()), {
      name: "cloudflare",
      database,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.cloudflare,
      mediaMaxAgeDays: null,
    });
    const routes: string[] = [];
    const app: Hono = makeApp(testPlatform(c), { onRoute: (r) => routes.push(r) });
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/publications/abc-123/check")).status).toBe(401); // refused by the login guard: still timed
    const cookie: string = await ownerCookie(c);
    expect((await app.request("/api/publications/abc-123/check", { headers: { cookie } })).status).not.toBe(401);
    expect(routes).toEqual(["/api/health", "/api/*", "/api/publications/:id/check"]);
  });
});
