import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CleanupService } from "../src/domain/services";
import type { Candidate, Publication } from "../src/domain/model";
import { AppLogger, DbSink, type LogEntry } from "../src/infra/log";
import { FileSink } from "../src/infra/log-node";
import { openNodeSql } from "../src/infra/node-db";
import { PASSWORD_ROUNDS } from "../src/infra/secrets";
import { SqliteCandidateRepo, SqliteLogRepo, SqlitePublicationRepo, SqliteResultRepo, SqliteSettings, type Sql } from "../src/infra/sqlite";
import { makeApp } from "../src/server/app";
import { buildContainer } from "../src/server/build";
import { makeContainer } from "../src/server/container";
import type { Runtime } from "../src/server/runtime";
import { FakeClock, MemoryStore, testConfig } from "./helpers";

const DAY = 86_400_000;
const root = () => mkdtempSync(join(tmpdir(), "aip-rt-"));
/** Two copies of the app on one database, like Cloudflare running several Workers. */
async function twoCopies() {
  const sql = await openNodeSql(":memory:");
  const rt = (): Runtime => ({ name: "cloudflare", sql, media: new MemoryStore(), logSinks: [], passwordRounds: PASSWORD_ROUNDS.cloudflare });
  const a = buildContainer(testConfig(root()), rt());
  const b = buildContainer(testConfig(root()), rt());
  await Promise.all([a.tuning.load(), b.tuning.load()]);
  return { sql, a, b };
}

describe("runtime: several copies of the app (Cloudflare)", () => {
  it("count failed logins together and lock in every copy", async () => {
    const { a, b } = await twoCopies();
    await a.auth.setAccount("me@example.com", "right password");
    for (let i = 0; i < 3; i++) await expect(a.auth.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    for (let i = 0; i < 2; i++) await expect(b.auth.login("me@example.com", "wrong")).rejects.toThrow("Wrong");
    await expect(a.auth.login("me@example.com", "right password")).rejects.toThrow("Too many tries");
  });

  it("see a setting changed in another copy after refresh", async () => {
    const { a, b } = await twoCopies();
    await a.tuning.set("accountPage", "12", []);
    expect(b.config.trends.accountPage).toBe(25);
    await b.tuning.refresh(0);
    expect(b.config.trends.accountPage).toBe(12);
  });

  it("share the Meta pause at 90%", async () => {
    const { sql, b } = await twoCopies();
    await new SqliteSettings(sql).set("state.metaUsage", JSON.stringify({ usage: 95, at: Date.now() }));
    expect(b.meta.pausedUntil).toBeNull();
    await b.meta.sync(true);
    expect(b.meta.pausedUntil).toBeGreaterThan(Date.now());
  });

  it("hash passwords lighter on Cloudflare; the Mac upgrades such a hash at the next login", async () => {
    const { sql, a } = await twoCopies();
    await a.auth.setAccount("me@example.com", "right password");
    const settings = new SqliteSettings(sql);
    expect((await settings.get("auth.password"))!.split("$")[1]).toBe(String(PASSWORD_ROUNDS.cloudflare));
    const mac = buildContainer(testConfig(root()), { name: "mac", sql, media: new MemoryStore(), logSinks: [], passwordRounds: PASSWORD_ROUNDS.mac });
    await mac.auth.login("me@example.com", "right password");
    expect((await settings.get("auth.password"))!.split("$")[1]).toBe(String(PASSWORD_ROUNDS.mac));
  });
});

describe("logs", () => {
  it("go to every sink; a broken sink does not break the app; the database keeps them for Settings", async () => {
    const sql = await openNodeSql(":memory:");
    const repo = new SqliteLogRepo(sql);
    const seen: LogEntry[] = [];
    const log = new AppLogger([{ write: (e) => void seen.push(e) }, { write: () => { throw new Error("disk full"); } }, new DbSink(repo)]);
    log.info("fetched 3 posts");
    log.warn("hashtag failed", { source: "hashtag:ootd" });
    log.error("publish failed");
    await log.flush();
    expect(seen.map((e) => e.level)).toEqual(["info", "warn", "error"]);
    expect((await repo.list(0, ["warn", "error"])).map((r) => r.msg)).toEqual(["publish failed", "hashtag failed"]);
    expect((await repo.list(0, ["warn"]))[0].data).toEqual({ source: "hashtag:ootd" });
    await repo.prune(Date.now() + 1);
    expect(await repo.list(0, ["info", "warn", "error"])).toEqual([]);
  });

  it("Mac: one file per day, files older than 14 days deleted", () => {
    const dir = root();
    writeFileSync(join(dir, "app-2026-11-01.log"), "old");
    writeFileSync(join(dir, "app-2026-12-01.log"), "recent");
    const sink = new FileSink(dir);
    sink.write({ at: new Date(2026, 11, 10, 9).getTime(), level: "warn", msg: "Meta usage 80%" });
    expect(readdirSync(dir).sort()).toEqual(["app-2026-12-01.log", "app-2026-12-10.log"]);
    expect(readFileSync(join(dir, "app-2026-12-10.log"), "utf8")).toMatch(/WARN +Meta usage 80%/);
  });

  it("API: /api/health needs no login; /api/logs does, and shows problems unless level=all", async () => {
    const dir = root();
    const c = await makeContainer(testConfig(dir), ":memory:");
    const app = makeApp(c);
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, runtime: "mac" });
    expect((await app.request("/api/logs")).status).toBe(401);
    await c.auth.setAccount("me@example.com", "right password");
    const cookie = (await app.request("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "me@example.com", password: "right password" }), headers: { "Content-Type": "application/json" } }))
      .headers.get("set-cookie")!.split(";")[0];
    c.log.info("all good");
    c.log.warn("watch out");
    await c.log.flush();
    const get = async (q: string) => (await (await app.request("/api/logs" + q, { headers: { cookie } })).json()).map((r: { msg: string }) => r.msg);
    expect(await get("")).toEqual(["watch out"]);
    expect(await get("?level=all")).toEqual(expect.arrayContaining(["all good", "watch out"]));
    expect(existsSync(join(dir, "logs"))).toBe(true);
  });
});

describe("cleanup of discarded Flow images", () => {
  it("deletes discarded images after 7 days, unless a post uses them", async () => {
    const sql: Sql = await openNodeSql(":memory:");
    const clock = new FakeClock();
    const results = new SqliteResultRepo(sql), ideas = new SqliteCandidateRepo(sql), pubs = new SqlitePublicationRepo(sql);
    const store = new MemoryStore();
    const old = clock.now() - 8 * DAY, recent = clock.now() - DAY;
    await ideas.save({ id: "idea-gone", postId: "p", status: "discarded", createdAt: old } as unknown as Candidate);
    await ideas.save({ id: "idea", postId: "p", status: "done", createdAt: old } as unknown as Candidate);
    const add = async (id: string, candidateId: string, status: "good" | "discarded" | "pending", statusAt: number) => {
      await store.put(`results/${id}.jpg`, new Uint8Array([1]));
      await results.save({ id, candidateId, file: `results/${id}.jpg`, status, createdAt: old, mediaIndex: null, statusAt });
    };
    await add("old-discarded", "idea", "discarded", old);
    await add("new-discarded", "idea", "discarded", recent);
    await add("good", "idea", "good", old);
    await add("used", "idea", "discarded", old);
    await add("of-gone-idea", "idea-gone", "pending", old);
    await pubs.save({ id: "pub", resultIds: ["used"], status: "draft", createdAt: old } as unknown as Publication);
    const n = await new CleanupService(results, ideas, pubs, store, clock).discardedImages();
    expect(n).toBe(2);
    expect((await results.list()).map((r) => r.id).sort()).toEqual(["good", "new-discarded", "used"]);
    expect([...store.files.keys()].sort()).toEqual(["results/good.jpg", "results/new-discarded.jpg", "results/used.jpg"]);
  });
});
