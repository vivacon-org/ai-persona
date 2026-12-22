import type { JsonValue, JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { buildContainer, type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { readJson, testConfig } from "../support/helpers";
import type { Hono } from "hono";

describe("api", () => {
  const root: string = mkdtempSync(join(tmpdir(), "aip-"));
  let raw: ReturnType<typeof makeApp>;
  let cont: Container;
  let rt: Runtime;
  let cookie: string = "";
  // Requests carry the login cookie made in beforeAll.
  const app: { request: (path: string, init?: RequestInit) => Response | Promise<Response> } = {
    request: (path: string, init: RequestInit = {}) =>
      raw.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } }),
  };
  beforeAll(async () => {
    const config: ReturnType<typeof testConfig> = testConfig(root);
    rt = await localRuntime(config, ":memory:");
    const c: Container = buildContainer(config, rt);
    await c.tuningService.load();
    raw = makeApp(c);
    cont = c;
    const empty: JsonObject = await readJson(await raw.request("/api/auth/status"));
    expect(empty.needsSetup).toBe(true);
    await c.authService.setAccount("Owner@Example.com", "correct horse"); // what npm run account does
    const res: Response = await raw.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
  });

  it("needs a login for the API and media, not for auth status", async () => {
    expect((await raw.request("/api/sources")).status).toBe(401);
    expect((await raw.request("/media/x.jpg")).status).toBe(401);
    expect(
      (await raw.request("/api/sources", { headers: { cookie: "aip_session=9999999999999.abc.def" } })).status,
    ).toBe(401);
    expect(await (await raw.request("/api/auth/status")).json()).toEqual({ needsSetup: false, loggedIn: false });
    expect((await readJson(await app.request("/api/auth/status"))).loggedIn).toBe(true);
  });

  it("login: no web route makes an account; wrong email or password refused; locked after 5 tries", async () => {
    const post: (path: string, json: JsonValue) => Response | Promise<Response> = (path: string, json: JsonValue) =>
      raw.request(path, {
        method: "POST",
        body: JSON.stringify(json),
        headers: { "Content-Type": "application/json" },
      });
    expect((await post("/api/auth/setup", { email: "x@y.z", password: "someone else" })).status).toBe(404);
    expect((await post("/api/auth/register", { email: "x@y.z", password: "someone else" })).status).toBe(404);
    expect((await post("/api/auth/login", { email: "other@example.com", password: "correct horse" })).status).toBe(401);
    const ok: Response = await post("/api/auth/login", { email: "owner@example.com ", password: "correct horse" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    for (let i: number = 0; i < 5; i++)
      expect((await post("/api/auth/login", { email: "owner@example.com", password: "wrong" })).status).toBe(401);
    expect((await post("/api/auth/login", { email: "owner@example.com", password: "correct horse" })).status).toBe(429);
  });

  it("app settings: only valid values, applied at once, saved in the database", async () => {
    const put: (key: string, value: string) => Response | Promise<Response> = (key: string, value: string) =>
      app.request("/api/settings/" + key, {
        method: "PUT",
        body: JSON.stringify({ value }),
        headers: { "Content-Type": "application/json" },
      });
    const s: { items: { key: string; value: string }[] } = await readJson<{ items: { key: string; value: string }[] }>(
      await app.request("/api/settings"),
    );
    expect(s.items.find((item) => item.key === "accountPage")?.value).toBe("25"); // from testConfig
    expect((await put("accountPage", "13")).status).toBe(400); // not a choice
    expect((await put("model1Rpm", "0")).status).toBe(400);
    expect((await put("model1Rpm", "2.5")).status).toBe(400);
    expect((await put("model1", "gpt-4")).status).toBe(400); // no model list without a key
    expect((await put("nope", "1")).status).toBe(400);
    expect((await put("accountPage", "8")).status).toBe(200);
    expect((await put("hashtagEveryHours", "0")).status).toBe(200);
    expect((await put("model1Rpm", "30")).status).toBe(200);
    expect(cont.config.trends.accountPage).toBe(8);
    expect(cont.config.gemini.limits[cont.config.gemini.textModels[0]!]?.rpm).toBe(30);
    expect(await rt.database.get("SELECT value FROM settings WHERE key = 'tune.accountPage'")).toEqual({ value: "8" });
  });

  it("persona: empty at first, saved in the database, name read from the Name: line", async () => {
    expect(await (await app.request("/api/persona")).json()).toEqual({ text: "", look: "", name: null });
    const put: (text: JsonValue) => Response | Promise<Response> = (text: JsonValue) =>
      app.request("/api/persona", {
        method: "PUT",
        body: JSON.stringify({ text }),
        headers: { "Content-Type": "application/json" },
      });
    const r: JsonObject = await readJson(await put("- **Name:** Celine Melita\n- Style: soft"));
    expect(r.name).toBe("Celine Melita");
    expect(await cont.personaRepo.profile()).toContain("Style: soft");
    expect((await put("x".repeat(20_001))).status).toBe(400);
    expect((await put(5)).status).toBe(400);
    // Her look for the image model is saved on its own and leaves the profile alone.
    const look: Response = await app.request("/api/persona", {
      method: "PUT",
      body: JSON.stringify({ look: "Long dark wavy hair, green eyes" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(await look.json()).toMatchObject({ look: "Long dark wavy hair, green eyes", name: "Celine Melita" });
    expect(await cont.personaRepo.profile()).toContain("Style: soft");
  });

  it("API keys: read-only, from the environment, hints only", async () => {
    const list: { name: string; set: boolean }[] = await readJson<{ name: string; set: boolean }[]>(
      await app.request("/api/keys"),
    );
    const expected: (string | boolean)[][] = [
      ["META_ACCESS_TOKEN", false],
      ["META_IG_USER_ID", false],
      ["META_PAGE_ID", false],
      ["YOUTUBE_ACCESS_TOKEN", false],
      ["YOUTUBE_CLIENT_ID", false],
      ["YOUTUBE_CLIENT_SECRET", false],
      ["YOUTUBE_REFRESH_TOKEN", false],
      ["TIKTOK_ACCESS_TOKEN", false],
      ["TIKTOK_CLIENT_KEY", false],
      ["TIKTOK_CLIENT_SECRET", false],
      ["TIKTOK_REFRESH_TOKEN", false],
      ["GEMINI_API_KEY", false],
      ...(cont.config.features.watermarkGeneralTab ? [["ANTIGRAVITY_API_KEY", false]] : []),
    ];
    expect(list.map((k: { name: string; set: boolean }) => [k.name, k.set])).toEqual(expected);
    const metaCheck: Response = await app.request("/api/keys/test/meta", { method: "POST" });
    expect(await metaCheck.json()).toMatchObject({ ok: false, message: "No token set" });
    const check: Response = await app.request("/api/keys/test/youtube", { method: "POST" });
    expect(await check.json()).toMatchObject({ ok: false, message: expect.stringContaining("YOUTUBE_ACCESS_TOKEN") });
    const tiktokCheck: Response = await app.request("/api/keys/test/tiktok", { method: "POST" });
    expect(await tiktokCheck.json()).toMatchObject({
      ok: false,
      message: expect.stringContaining("TIKTOK_ACCESS_TOKEN"),
    });
    expect(
      (
        await app.request("/api/keys/GEMINI_API_KEY", {
          method: "PUT",
          body: JSON.stringify({ value: "x" }),
          headers: { "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(404);
  });

  it("adds and lists sources; ids with ':' work in the path", async () => {
    const add: Response = await app.request("/api/sources", {
      method: "POST",
      body: JSON.stringify({ kind: "account", name: "@Tina" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(add.status).toBe(200);
    const list: { id: string }[] = await readJson<{ id: string }[]>(await app.request("/api/sources"));
    expect(list.map((s: { id: string }) => s.id)).toEqual(["account:tina"]);
    const patch: Response = await app.request("/api/sources/" + encodeURIComponent("account:tina"), {
      method: "PATCH",
      body: JSON.stringify({ active: false }),
      headers: { "Content-Type": "application/json" },
    });
    expect(patch.status).toBe(200);
  });

  it("maps domain errors to HTTP codes", async () => {
    expect((await app.request("/api/trends/nope/pick", { method: "POST" })).status).toBe(404);
    const bad: Response = await app.request("/api/publications", {
      method: "POST",
      body: JSON.stringify({ resultIds: [] }),
      headers: { "Content-Type": "application/json" },
    });
    expect(bad.status).toBe(400);
    expect((await readJson(bad)).error).toContain("1 to 10");
  });

  it("does not serve files outside the media folder", async () => {
    expect((await app.request("/media/..%2F..%2F.env")).status).toBe(404);
  });

  it("status says auto-publish is off without a public media URL", async () => {
    const s: JsonObject = await readJson(await app.request("/api/status"));
    expect(s.autoPublish).toBe(false);
  });

  it("adding a new source immediately triggers onFetch for that source", async () => {
    const queued: string[][] = [];
    const customApp: Hono = makeApp(cont, {
      onFetch: async (ids) => (queued.push(ids), { queued: ids.length }),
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
    const failingContainer: Container = {
      ...cont,
      healthCheck: async () => {
        throw new Error("SQLITE_ERROR: secret_table leaked");
      },
    };
    const failingApp: Hono = makeApp(failingContainer);
    const res: Response = await failingApp.request("/api/health");
    expect(res.status).toBe(500);
    const payload: JsonObject = await readJson(res);
    expect(payload.error).toBe("Internal server error");
    expect(payload.code).toBe("INTERNAL_SERVER_ERROR");
    expect(typeof payload.requestId).toBe("string");
    expect(JSON.stringify(payload)).not.toContain("secret_table");
  });
});
