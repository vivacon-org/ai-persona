import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CleanupService } from "../../src/modules/studio";
import type { Candidate } from "../../src/modules/studio";
import type { Publication } from "../../src/modules/publishing";
import { KV_MAX_AGE_DAYS, KvMediaStore } from "../../src/modules/shared/infra/storage/kv-media-store";
import { R2MediaStore } from "../../src/modules/shared/infra/storage/r2-media-store";
import { AppLogger } from "../../src/modules/shared/infra/logging/app-logger";
import type { LogEntry } from "../../src/modules/shared/infra/logging/model/log-entry";
import { DbSink } from "../../src/modules/shared/infra/logging/db-sink";
import { FileSink } from "../../src/modules/shared/infra/logging/log-node";
import { openNodeSql } from "../../src/modules/shared/infra/persistence/node-db";
import { PASSWORD_ROUNDS } from "../../src/modules/shared/infra/config/secrets";
import { SqliteCandidateRepo, SqliteResultRepo } from "../../src/modules/studio";
import { SqliteLogRepo, SqliteSettings } from "../../src/modules/settings";
import { SqlitePublicationRepo } from "../../src/modules/publishing";
import type { Sql } from "../../src/modules/shared/infra/persistence/sqlite";
import { makeApp } from "../../src/app/app";
import { buildContainer } from "../../src/app/build";
import { makeContainer } from "../../src/app/container";
import type { Runtime } from "../../src/app/runtime";
import { cloudflareMedia } from "../../src/worker/runtime";
import { FakeClock, MemoryStore, testConfig } from "../support/helpers";

const DAY: 86400000 = 86_400_000;
const root: () => string = () => mkdtempSync(join(tmpdir(), "aip-rt-"));
/** Two copies of the app on one database, like Cloudflare running several Workers. */
async function twoCopies() {
  const sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
  const rt: () => Runtime = (): Runtime => ({
    name: "cloudflare",
    sql,
    media: new MemoryStore(),
    logSinks: [],
    passwordRounds: PASSWORD_ROUNDS.cloudflare,
    mediaMaxAgeDays: null,
  });
  const a: ReturnType<typeof buildContainer> = buildContainer(testConfig(root()), rt());
  const b: ReturnType<typeof buildContainer> = buildContainer(testConfig(root()), rt());
  await Promise.all([a.tuning.load(), b.tuning.load()]);
  return { sql, a, b };
}

describe("runtime: several copies of the app (Cloudflare)", () => {
  it("count failed logins together and lock in every copy", async () => {
    const {
      a,
      b,
    }: {
      sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql;
      a: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
      b: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
    } = await twoCopies();
    await a.auth.setAccount("me@example.com", "right password");
    for (let i: number = 0; i < 3; i++) await expect(a.auth.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    for (let i: number = 0; i < 2; i++) await expect(b.auth.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    await expect(a.auth.login("me@example.com", "right password")).rejects.toThrow("Too many tries");
  });

  it("see a setting changed in another copy after refresh", async () => {
    const {
      a,
      b,
    }: {
      sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql;
      a: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
      b: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
    } = await twoCopies();
    await a.tuning.set("accountPage", "12", []);
    expect(b.config.trends.accountPage).toBe(25);
    await b.tuning.refresh(0);
    expect(b.config.trends.accountPage).toBe(12);
  });

  it("share the Meta pause at 90%", async () => {
    const {
      sql,
      b,
    }: {
      sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql;
      a: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
      b: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
    } = await twoCopies();
    await new SqliteSettings(sql).set("state.metaUsage", JSON.stringify({ usage: 95, at: Date.now() }));
    expect(b.meta.pausedUntil).toBeNull();
    await b.meta.sync(true);
    expect(b.meta.pausedUntil).toBeGreaterThan(Date.now());
  });

  it("hash passwords lighter on Cloudflare; the Mac upgrades such a hash at the next login", async () => {
    const {
      sql,
      a,
    }: {
      sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql;
      a: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
      b: {
        runtime: "mac" | "cloudflare";
        log: AppLogger;
        logRepo: SqliteLogRepo;
        cleanupService: CleanupService;
        config: import("../../src/modules/shared/domain/valueobject/config").Config;
        db: Sql;
        files: import("../../src/modules/shared/domain/port/media-store").MediaStore;
        meta: import("../../src/modules/shared/infra/client/meta-graph").MetaGraph;
        gemini: import("../../src/modules/shared/infra/client/gemini-client").GeminiClient;
        limiter: import("../../src/modules/shared/infra/client/rate-limiter").RateLimiter;
        hashtags: import("../../src/modules/trends/index").SqliteHashtagCache;
        sourceStatsRepo: import("../../src/modules/trends/index").SqliteSourceStatsRepo;
        auth: import("../../src/modules/settings/index").Auth;
        tuning: import("../../src/modules/settings/index").TuningStore;
        persona: import("../../src/modules/settings/index").StoredPersona;
        models: import("../../src/modules/shared/infra/client/model-catalog").ModelCatalog;
        sourcesService: import("../../src/modules/trends/index").SourcesService;
        trendFetchService: import("../../src/modules/trends/index").TrendFetcher;
        trendsService: import("../../src/modules/trends/index").TrendsService;
        candidatesService: import("../../src/modules/studio/index").CandidatesService;
        postsService: import("../../src/modules/publishing/index").PostsService;
        publishingService: import("../../src/modules/publishing/index").PublishingService;
        insightsService: import("../../src/modules/publishing/index").InsightsService;
        watermark: import("../../src/app/watermark-feature").WatermarkFeature | null;
        housekeeping: () => Promise<void>;
      };
    } = await twoCopies();
    await a.auth.setAccount("me@example.com", "right password");
    const settings: SqliteSettings = new SqliteSettings(sql);
    expect((await settings.get("auth.password"))!.split("$")[1]).toBe(String(PASSWORD_ROUNDS.cloudflare));
    const mac: ReturnType<typeof buildContainer> = buildContainer(testConfig(root()), {
      name: "mac",
      sql,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.mac,
      mediaMaxAgeDays: null,
    });
    await mac.auth.login("me@example.com", "right password");
    expect((await settings.get("auth.password"))!.split("$")[1]).toBe(String(PASSWORD_ROUNDS.mac));
  });
});

describe("logs", () => {
  it("go to every sink; a broken sink does not break the app; the database keeps them for Settings", async () => {
    const sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const repo: SqliteLogRepo = new SqliteLogRepo(sql);
    const seen: LogEntry[] = [];
    const log: AppLogger = new AppLogger([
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
    await log.flush();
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
    const sink: FileSink = new FileSink(dir);
    sink.write({ at: new Date(2026, 11, 10, 9).getTime(), level: "warn", msg: "Meta usage 80%" });
    expect(readdirSync(dir).sort()).toEqual(["app-2026-12-01.log", "app-2026-12-10.log"]);
    expect(readFileSync(join(dir, "app-2026-12-10.log"), "utf8")).toMatch(/WARN +Meta usage 80%/);
  });

  it("API: /api/health needs no login; /api/logs does, and shows problems unless level=all", async () => {
    const dir: string = root();
    const c: Awaited<ReturnType<typeof makeContainer>> = await makeContainer(testConfig(dir), ":memory:");
    const app: import("hono").Hono = makeApp(c);
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, runtime: "mac" });
    expect((await app.request("/api/logs")).status).toBe(401);
    await c.auth.setAccount("me@example.com", "right password");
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
    await c.log.flush();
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
    const sql: Sql = await openNodeSql(":memory:");
    const clock: FakeClock = new FakeClock();
    const results: SqliteResultRepo = new SqliteResultRepo(sql),
      ideas: SqliteCandidateRepo = new SqliteCandidateRepo(sql),
      pubs: SqlitePublicationRepo = new SqlitePublicationRepo(sql);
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
    await pubs.save({ id: "pub", resultIds: ["used"], status: "draft", createdAt: old } as object as Publication);
    const n: number = await new CleanupService(results, ideas, pubs, store, clock).discardedImages();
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
    const sql: Sql = await openNodeSql(":memory:");
    const clock: FakeClock = new FakeClock();
    const results: SqliteResultRepo = new SqliteResultRepo(sql),
      ideas: SqliteCandidateRepo = new SqliteCandidateRepo(sql),
      pubs: SqlitePublicationRepo = new SqlitePublicationRepo(sql);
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
    ) => pubs.save({ id, resultIds, status, createdAt: old } as object as Publication);
    await pub("p1", ["in-published"], "published");
    await pub("p2", ["in-draft"], "draft");
    await pub("p3", ["in-scheduled"], "scheduled");
    await pub("p4", ["in-failed"], "failed");
    const n: number = await new CleanupService(results, ideas, pubs, store, clock).staleImages(5);
    expect(n).toBe(3);
    const kept: string[] = ["in-draft", "in-failed", "in-scheduled", "recent"];
    expect((await results.list()).map((r) => r.id).sort()).toEqual(kept);
    expect([...store.files.keys()].sort()).toEqual(kept.map((id) => `results/${id}.jpg`));
  });

  it("runs hourly only when the runtime says images expire", async () => {
    const sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const results: SqliteResultRepo = new SqliteResultRepo(sql);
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
      sql,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.cloudflare,
      mediaMaxAgeDays,
    });
    await buildContainer(testConfig(root()), rt(null)).housekeeping();
    expect(await results.find("old")).not.toBeNull();
    await buildContainer(testConfig(root()), rt(5)).housekeeping();
    expect(await results.find("old")).toBeNull();
  });
});

describe("Cloudflare image stores", () => {
  /** A KV namespace in memory, with the calls the Worker makes. */
  const memoryKv: () => {
    data: Map<string, Uint8Array<ArrayBufferLike>>;
    get(key: string): Promise<ArrayBuffer | null>;
    put(key: string, value: ArrayBuffer | Uint8Array): Promise<void>;
    delete(key: string): Promise<void>;
  } = () => {
    const data: Map<string, Uint8Array<ArrayBufferLike>> = new Map<string, Uint8Array>();
    return {
      data,
      async get(key: string) {
        const v: Uint8Array<ArrayBufferLike> | undefined = data.get(key);
        return v ? (v.slice().buffer as ArrayBuffer) : null;
      },
      async put(key: string, value: ArrayBuffer | Uint8Array) {
        data.set(key, new Uint8Array(value));
      },
      async delete(key: string) {
        data.delete(key);
      },
    };
  };

  it("KV stores, reads and deletes images; public links only for Flow results", async () => {
    const kv: {
      data: Map<string, Uint8Array<ArrayBufferLike>>;
      get(key: string): Promise<ArrayBuffer | null>;
      put(key: string, value: ArrayBuffer | Uint8Array): Promise<void>;
      delete(key: string): Promise<void>;
    } = memoryKv();
    const store: KvMediaStore = new KvMediaStore(kv, "https://app.test/pub/");
    expect(await store.put("results/a.jpg", new Uint8Array([1, 2, 3]))).toBe("results/a.jpg");
    expect([...(await store.read("results/a.jpg"))]).toEqual([1, 2, 3]);
    expect(store.publicUrl("results/a.jpg")).toBe("https://app.test/pub/results/a.jpg");
    expect(store.publicUrl("refs/x.jpg")).toBeNull();
    await store.remove("results/a.jpg");
    await expect(store.read("results/a.jpg")).rejects.toThrow("File not found");
    await store.remove("results/a.jpg"); // already gone: no error
  });

  it("KV refuses an image over 25 MB instead of failing later", async () => {
    const store: KvMediaStore = new KvMediaStore(memoryKv(), null);
    await expect(store.put("results/big.jpg", new Uint8Array(KvMediaStore.MAX_BYTES + 1))).rejects.toThrow(/25 MB/);
  });

  it("the Worker uses the store wrangler.jsonc gives it: R2 keeps images, KV keeps them KV_MAX_AGE_DAYS", () => {
    const r2: { get: () => Promise<null>; put: () => Promise<undefined>; delete: () => Promise<undefined> } = {
      get: async () => null,
      put: async () => undefined,
      delete: async () => undefined,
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
    const sql: import("../../src/modules/shared/infra/persistence/node-sql").NodeSql = await openNodeSql(":memory:");
    const c: ReturnType<typeof buildContainer> = buildContainer(testConfig(root()), {
      name: "cloudflare",
      sql,
      media: new MemoryStore(),
      logSinks: [],
      passwordRounds: PASSWORD_ROUNDS.cloudflare,
      mediaMaxAgeDays: null,
    });
    const routes: string[] = [];
    const app: import("hono").Hono = makeApp(c, { onRoute: (r) => routes.push(r) });
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/publications/abc-123/check")).status).toBe(401); // refused by the login guard: still timed
    expect(routes).toEqual(["/api/health", "/api/publications/:id/check"]);
  });
});
