import type { JsonValue, JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { buildPlatform, type Platform } from "@/app/platform";
import { localRuntime } from "@/app/container";
import { MemoryMailer, readJson, testConfig } from "../support/helpers";
import type { Hono } from "hono";

describe("api", () => {
  const root: string = mkdtempSync(join(tmpdir(), "aip-"));
  let raw: ReturnType<typeof makeApp>;
  let platform: Platform;
  let cookie: string = "";
  // Requests carry the login cookie made in beforeAll.
  const app: { request: (path: string, init?: RequestInit) => Response | Promise<Response> } = {
    request: (path: string, init: RequestInit = {}) =>
      raw.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } }),
  };
  const post: (path: string, json: JsonValue, headers?: Record<string, string>) => Response | Promise<Response> = (
    path,
    json,
    headers = {},
  ) =>
    raw.request(path, {
      method: "POST",
      body: JSON.stringify(json),
      headers: { "Content-Type": "application/json", ...headers },
    });
  beforeAll(async () => {
    const config: ReturnType<typeof testConfig> = testConfig(root);
    platform = buildPlatform(config, { ...(await localRuntime(config, ":memory:")), mailer: new MemoryMailer() });
    raw = makeApp(platform);
    await platform.accountService.setOwnerAccount("Owner@Example.com", "correct horse"); // what npm run account does
    const res: Response = await post("/api/auth/login", { email: "owner@example.com", password: "correct horse" });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
  });

  it("needs a login for the API and media, not for auth status", async () => {
    expect((await raw.request("/api/sources")).status).toBe(401);
    expect((await raw.request("/media/x.jpg")).status).toBe(401);
    expect(
      (await raw.request("/api/sources", { headers: { cookie: "aip_session=9999999999999.abc.def" } })).status,
    ).toBe(401);
    expect(await (await raw.request("/api/auth/status")).json()).toEqual({
      loggedIn: false,
      email: null,
      personaId: null,
      personas: [],
      signupOpen: true,
    });
    expect(await readJson(await app.request("/api/auth/status"))).toMatchObject({
      loggedIn: true,
      email: "owner@example.com",
    });
  });

  it("sign-up makes a new account with its own session; an email has one account; bad paths are refused", async () => {
    const res: Response = await post("/api/auth/register", { email: "New@Example.com", password: "another horse" });
    expect(res.status).toBe(200);
    const newCookie: string = res.headers.get("set-cookie")!.split(";")[0] ?? "";
    expect(await readJson(await raw.request("/api/auth/status", { headers: { cookie: newCookie } }))).toMatchObject({
      loggedIn: true,
      email: "new@example.com",
    });
    expect((await post("/api/auth/register", { email: "new@example.com", password: "yet another" })).status).toBe(409);
    expect((await post("/api/auth/register", { email: "not-an-email", password: "yet another" })).status).toBe(400);
    expect((await post("/api/auth/register", { email: "short@example.com", password: "short" })).status).toBe(400);
    expect((await post("/api/auth/setup", { email: "x@y.z", password: "someone else" })).status).toBe(401);
    expect((await app.request("/media/..%2F..%2F.env")).status).toBe(404);
  });

  it("status says auto-publish is off without a public media URL", async () => {
    const s: JsonObject = await readJson(await app.request("/api/status"));
    expect(s.autoPublish).toBe(false);
  });

  it("adding a new source immediately triggers onFetch for that source", async () => {
    const queued: string[][] = [];
    const customApp: Hono = makeApp(platform, {
      onFetch: async (_persona, ids) => (queued.push(ids), { queued: ids.length }),
    });
    const add: Response = await customApp.request("/api/sources", {
      method: "POST",
      body: JSON.stringify({ kind: "account", name: "@alice" }),
      headers: { "Content-Type": "application/json", cookie },
    });
    expect(add.status).toBe(200);
    expect(queued).toEqual([["account:alice"]]);
  });

  it("combined tab endpoints return all data in one call and /api/status includes counts", async () => {
    const res: [Response, Response, Response, Response, Response, Response] = await Promise.all([
      app.request("/api/status"),
      app.request("/api/today"),
      app.request("/api/trends/view?days=7"),
      app.request("/api/studio"),
      app.request("/api/posts/view"),
      app.request("/api/setup"),
    ]);
    const [status, today, trends, studio, posts, setup]: JsonObject[] = await Promise.all(res.map((r) => readJson(r)));
    expect(status?.counts).toMatchObject({
      needPrompt: 0,
      needImages: 0,
      toReview: 0,
      ready: 0,
      drafts: 0,
      failed: 0,
      scheduled: 0,
    });
    expect(Object.keys(today ?? {}).sort()).toEqual(["insights", "publications", "trends"]);
    expect(Object.keys(trends ?? {}).sort()).toEqual(["sources", "trends"]);
    expect(Object.keys(studio ?? {}).sort()).toEqual(["candidates", "publications"]);
    expect(Object.keys(posts ?? {}).sort()).toEqual(["insights", "publications", "results"]);
    expect(Object.keys(setup ?? {}).sort()).toEqual(["growth", "hashtags", "sources"]);
  });

  it("validates publishing JSON bodies at runtime and returns 400 on malformed input", async () => {
    const badSubmit: Response = await app.request("/api/publications/p1/submit", {
      method: "POST",
      body: JSON.stringify({ mode: "something-invalid", scheduledAt: "not-a-timestamp" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(badSubmit.status).toBe(400);

    const badTime: Response = await app.request("/api/publications/p1/submit", {
      method: "POST",
      body: JSON.stringify({ mode: "schedule", scheduledAt: -5 }),
      headers: { "Content-Type": "application/json" },
    });
    expect(badTime.status).toBe(400);

    const badCreate: Response = await app.request("/api/publications", {
      method: "POST",
      body: JSON.stringify({ resultIds: "not-an-array" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(badCreate.status).toBe(400);
  });

  it("masks unexpected 500 error messages and includes requestId", async () => {
    const failingPlatform: Platform = {
      ...platform,
      healthCheck: async () => {
        throw new Error("SQLITE_ERROR: secret_table leaked");
      },
    };
    const failingApp: Hono = makeApp(failingPlatform);
    const res: Response = await failingApp.request("/api/health");
    expect(res.status).toBe(500);
    const payload: JsonObject = await readJson(res);
    expect(payload.error).toBe("Internal server error");
    expect(payload.code).toBe("INTERNAL_SERVER_ERROR");
    expect(typeof payload.requestId).toBe("string");
    expect(JSON.stringify(payload)).not.toContain("secret_table");
  });
});
