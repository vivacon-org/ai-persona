import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { buildPlatform, type Platform } from "@/app/platform";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { PublicationRepoImpl, type Publication } from "@/modules/publishing";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { LogSink } from "@/modules/shared/infra/logging/model/log-sink";
import { PersonaMediaStore } from "@/modules/shared/infra/storage/persona-media-store";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

type Session = { cookie: string; personaId: string };

describe("personas: accounts and isolation", () => {
  const mailer: MemoryMailer = new MemoryMailer();
  let runtime: Runtime;
  let platform: Platform;
  let app: Hono;
  let alice: Session;
  let bob: Session;

  const json = (path: string, body: unknown, cookie = "", method = "POST"): Promise<Response> | Response =>
    app.request(path, {
      method,
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    });
  const get = (path: string, cookie: string): Promise<Response> | Response =>
    app.request(path, { headers: { cookie } });
  const cookieOf = (res: Response): string => res.headers.get("set-cookie")?.split(";")[0] ?? "";
  async function register(email: string, password: string): Promise<Session> {
    const res: Response = await json("/api/auth/register", { email, password });
    expect(res.status).toBe(200);
    const cookie: string = cookieOf(res);
    const session = await platform.accountService.session(cookie.split("=")[1]);
    return { cookie, personaId: session!.personaId };
  }

  beforeAll(async () => {
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-personas-")));
    runtime = { ...(await localRuntime(config, ":memory:")), media: new MemoryStore(), mailer };
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
    alice = await register("alice@example.com", "alice password");
    bob = await register("bob@example.com", "bob password");
  });

  it("gives each sign-up its own persona, with the starter style presets", async () => {
    expect(alice.personaId).not.toBe(bob.personaId);
    expect(alice.personaId).toMatch(/^t_/);
    const library: JsonObject = await readJson(await get("/api/persona/library", alice.cookie));
    expect((library.presets as unknown[]).length).toBeGreaterThan(0);
  });

  it("never shows one persona's data to another", async () => {
    expect((await json("/api/sources", { kind: "account", name: "@alices_pick" }, alice.cookie)).status).toBe(200);
    expect((await json("/api/persona", { profile: "Alice's character" }, alice.cookie, "PUT")).status).toBeLessThan(
      500,
    );
    const aliceSources: { id: string }[] = await readJson(await get("/api/sources", alice.cookie));
    const bobSources: { id: string }[] = await readJson(await get("/api/sources", bob.cookie));
    expect(aliceSources.map((source) => source.id)).toContain("account:alices_pick");
    expect(bobSources.map((source) => source.id)).not.toContain("account:alices_pick");
    // Same id in another persona is another row: Bob deleting "his" copy does not touch Alice's.
    expect(
      (await app.request("/api/sources/account:alices_pick", { method: "DELETE", headers: { cookie: bob.cookie } }))
        .status,
    ).toBeLessThan(500);
    const after: { id: string }[] = await readJson(await get("/api/sources", alice.cookie));
    expect(after.map((source) => source.id)).toContain("account:alices_pick");
  });

  it("never lets a request or a background job reach another persona's post", async () => {
    const hers = await platform.personaContainer(alice.personaId);
    const his = await platform.personaContainer(bob.personaId);
    const now: number = Date.now();
    const post: Publication = {
      id: "alices-post",
      resultIds: ["alices-picture"],
      caption: "Hers",
      hashtags: [],
      altText: "",
      locationId: null,
      collaborators: [],
      aiLabel: true,
      paidPartnership: false,
      offerId: null,
      platforms: ["instagram"],
      mode: "schedule",
      scheduledAt: now - 1000,
      status: "scheduled",
      results: [{ platform: "instagram", ok: false, error: "lost", unconfirmed: true }],
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    const repo = new PublicationRepoImpl(runtime.database, alice.personaId);
    await repo.save(post);
    const before: Publication | null = await repo.find(post.id);
    // What the every-minute timer and the queue do for a persona, with the ID of somebody else's post.
    expect(await his.publishingService.dueIds()).toEqual([]);
    expect(await his.publishingService.publishOne(post.id)).toBe(false);
    expect(await hers.publishingService.dueIds()).toEqual([post.id]);
    const path: string = `/api/publications/${post.id}`;
    const asked: Response[] = await Promise.all([
      json(`${path}/settle`, { platform: "instagram", online: true }, bob.cookie),
      json(`${path}/submit`, { mode: "now" }, bob.cookie),
      json(`${path}/unschedule`, {}, bob.cookie),
      json(`${path}/posted`, {}, bob.cookie),
      json(path, { caption: "His" }, bob.cookie, "PATCH"),
    ]);
    expect(asked.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404]);
    expect(await repo.find(post.id)).toEqual(before);
    await repo.remove(post.id);
  });

  it("keeps each persona's files in its own folder of the media store", async () => {
    const image: Uint8Array = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const res: Response = await app.request("/api/persona/media?w=10&h=10", {
      method: "POST",
      body: image,
      headers: { "Content-Type": "image/png", cookie: alice.cookie },
    });
    expect(res.status).toBe(200);
    const media: { file: string } = await readJson(res);
    const stored: string[] = [...(runtime.media as MemoryStore).files.keys()];
    expect(stored.some((key) => key.includes(`/${alice.personaId}/`))).toBe(true);
    // Bob asking for Alice's key reads from his own folder: not found.
    expect((await get(`/media/${media.file}`, bob.cookie)).status).toBe(404);
    expect((await get(`/media/${media.file}`, alice.cookie)).status).toBe(200);
  });

  it("stores API keys encrypted, shows only a hint, and uses them in that persona only", async () => {
    const secret: string = "AIzaSy-very-secret-gemini-key-123";
    const saved: Response = await json("/api/keys/GEMINI_API_KEY", { value: secret }, alice.cookie, "PUT");
    expect(saved.status).toBe(200);
    expect(JSON.stringify(await readJson(saved))).not.toContain(secret);
    const row = await runtime.database.get(
      "SELECT value FROM persona_keys WHERE persona_id = ? AND name = ?",
      alice.personaId,
      "GEMINI_API_KEY",
    );
    expect(String(row?.value)).toMatch(/^v1\./);
    expect(String(row?.value)).not.toContain(secret);
    expect((await platform.personaContainer(alice.personaId)).config.gemini.apiKey).toBe(secret);
    expect((await platform.personaContainer(bob.personaId)).config.gemini.apiKey).toBe("");
    // A ciphertext copied into another persona does not decrypt there (bound to persona and name).
    await runtime.database.run(
      "INSERT INTO persona_keys (persona_id, name, value, updated_at) VALUES (?, ?, ?, 0)",
      bob.personaId,
      "GEMINI_API_KEY",
      String(row?.value),
    );
    platform.invalidate(bob.personaId);
    expect((await platform.personaContainer(bob.personaId)).config.gemini.apiKey).toBe("");
    expect((await json("/api/keys/NOT_A_KEY", { value: "x" }, alice.cookie, "PUT")).status).toBe(404);
    expect((await json("/api/keys/GEMINI_API_KEY", { value: "two words" }, alice.cookie, "PUT")).status).toBe(400);
    expect(
      (await app.request("/api/keys/GEMINI_API_KEY", { method: "DELETE", headers: { cookie: alice.cookie } })).status,
    ).toBe(200);
    expect((await platform.personaContainer(alice.personaId)).config.gemini.apiKey).toBe("");
  });

  it("logs out one session only; a password change ends the others", async () => {
    const second: string = cookieOf(
      await json("/api/auth/login", { email: "alice@example.com", password: "alice password" }),
    );
    expect((await app.request("/api/auth/logout", { method: "POST", headers: { cookie: second } })).status).toBe(200);
    expect((await get("/api/sources", second)).status).toBe(401);
    expect((await get("/api/sources", alice.cookie)).status).toBe(200);

    const third: string = cookieOf(
      await json("/api/auth/login", { email: "alice@example.com", password: "alice password" }),
    );
    // 400, not 401: a 401 would log the browser out
    expect((await json("/api/auth/password", { current: "wrong one", next: "new alice password" }, third)).status).toBe(
      400,
    );
    expect(
      (await json("/api/auth/password", { current: "alice password", next: "new alice password" }, third)).status,
    ).toBe(200);
    platform.accountService.forgetCachedSessions();
    expect((await get("/api/sources", alice.cookie)).status).toBe(401);
    alice = {
      ...alice,
      cookie: cookieOf(await json("/api/auth/login", { email: "alice@example.com", password: "new alice password" })),
    };
    expect((await get("/api/sources", alice.cookie)).status).toBe(200);
  });

  it("resets a forgotten password by email link, once; never says whether an email has an account", async () => {
    mailer.sent.length = 0;
    expect(await readJson(await json("/api/auth/forgot", { email: "nobody@example.com" }))).toEqual({ ok: true });
    expect(mailer.sent).toHaveLength(0);
    expect(await readJson(await json("/api/auth/forgot", { email: "BOB@example.com" }))).toEqual({ ok: true });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toBe("bob@example.com");
    const token: string = decodeURIComponent(/#reset-password\/([^\s"<]+)/.exec(mailer.sent[0]!.text)![1]!);
    // A second request within a minute sends nothing more.
    await json("/api/auth/forgot", { email: "bob@example.com" });
    expect(mailer.sent).toHaveLength(1);
    expect((await json("/api/auth/reset", { token, password: "bob new password" })).status).toBe(200);
    expect((await json("/api/auth/reset", { token, password: "bob other password" })).status).toBe(400);
    platform.accountService.forgetCachedSessions();
    expect((await get("/api/sources", bob.cookie)).status).toBe(401);
    expect((await json("/api/auth/login", { email: "bob@example.com", password: "bob new password" })).status).toBe(
      200,
    );
  });

  it("never writes a reset link to the log of a public server: without a mail provider it says so", async () => {
    const lines: string[] = [];
    const sink = { write: (entry: object): void => void lines.push(JSON.stringify(entry)) } as LogSink;
    const forgot = async (appUrl: string | null, origin: string): Promise<Response> => {
      const config = { ...testConfig(mkdtempSync(join(tmpdir(), "aip-mail-"))), appUrl };
      const { mailer: _none, ...withoutMail } = runtime;
      const server = makeApp(buildPlatform(config, { ...withoutMail, logSinks: [sink] }));
      return server.request(`${origin}/api/auth/forgot`, {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com" }),
        headers: { "Content-Type": "application/json" },
      });
    };
    const online: string = "https://app.example";
    // The second one names this computer as the host, which a stranger can do too.
    for (const origin of [online, "http://localhost"]) {
      const refused: Response = await forgot(online, origin);
      expect(refused.status).toBe(503);
      expect((await readJson<{ error: string }>(refused)).error).toContain("cannot send emails");
    }
    expect(lines.join()).not.toContain("reset-password");
    expect((await forgot(null, "http://localhost")).status).toBe(200);
    expect(lines.join()).toContain("http://localhost/#reset-password/");
  });

  it("locks an account for a minute after 5 wrong passwords", async () => {
    for (let i: number = 0; i < 5; i++)
      expect((await json("/api/auth/login", { email: "bob@example.com", password: "wrong" })).status).toBe(401);
    expect((await json("/api/auth/login", { email: "bob@example.com", password: "bob new password" })).status).toBe(
      429,
    );
  });

  it("keeps the lock when many wrong guesses arrive at once", async () => {
    const guesses: Response[] = await Promise.all(
      Array.from({ length: 12 }, () => json("/api/auth/login", { email: "alice@example.com", password: "wrong" })),
    );
    expect(guesses.every((response) => response.status === 401 || response.status === 429)).toBe(true);
    expect((await json("/api/auth/login", { email: "alice@example.com", password: "alice password" })).status).toBe(
      429,
    );
  });

  it("refuses sign-up when it is closed", async () => {
    const config = { ...testConfig(mkdtempSync(join(tmpdir(), "aip-closed-"))), signupOpen: false };
    const closed: Hono = makeApp(buildPlatform(config, { ...(await localRuntime(config, ":memory:")), mailer }));
    expect(await readJson(await closed.request("/api/auth/status"))).toMatchObject({ signupOpen: false });
    const res: Response = await closed.request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "eve@example.com", password: "eve password" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(403);
  });
  it("integrations: listed from the plugins; switched off and on per persona; Disconnect deletes the keys", async () => {
    type View = { id: string; enabled: boolean; keys: { name: string; set: boolean }[]; connection: unknown };
    // Own accounts: earlier tests sign the shared ones out.
    const alice: Session = await register("carol@example.com", "carol password");
    const bob: Session = await register("dave@example.com", "dave password");
    const list = async (cookie: string): Promise<View[]> => readJson<View[]>(await get("/api/integrations", cookie));
    const textAiState = async (): Promise<string | undefined> =>
      (await (await platform.personaContainer(alice.personaId)).integrations.features()).find(
        ({ id }) => id === "text-ai",
      )?.state;
    const first: Response = await get("/api/integrations", alice.cookie);
    expect(first.status, await first.clone().text()).toBe(200);
    const ids: string[] = (await list(alice.cookie)).map((view) => view.id);
    expect(ids).toEqual(["meta", "youtube", "tiktok", "cloudflare", "gemini", "flow"]);
    expect((await list(alice.cookie)).find((view) => view.id === "tiktok")?.keys.map((key) => key.name)).toEqual([
      "TIKTOK_ACCESS_TOKEN",
    ]);

    expect((await json("/api/keys/GEMINI_API_KEY", { value: "alice-gemini-key" }, alice.cookie, "PUT")).status).toBe(
      200,
    );
    expect((await json("/api/integrations/gemini", { enabled: false }, alice.cookie, "PUT")).status).toBe(200);
    expect((await list(alice.cookie)).find((view) => view.id === "gemini")?.enabled).toBe(false);
    expect((await list(bob.cookie)).find((view) => view.id === "gemini")?.enabled).toBe(true);
    // Off: the core gets no Gemini key, and the key itself is kept.
    expect(await textAiState()).toBe("not_connected");
    expect(await readJson(await json("/api/integrations/gemini/test", {}, alice.cookie))).toEqual({
      ok: false,
      message: "This integration is turned off.",
    });
    expect((await json("/api/integrations/gemini", { enabled: true }, alice.cookie, "PUT")).status).toBe(200);
    expect(await textAiState()).toBe("ready");

    expect(
      (
        await app.request("/api/integrations/gemini/connection", {
          method: "DELETE",
          headers: { cookie: alice.cookie },
        })
      ).status,
    ).toBe(200);
    expect((await list(alice.cookie)).find((view) => view.id === "gemini")?.keys[0]?.set).toBe(false);
    expect((await json("/api/integrations/nope", { enabled: false }, alice.cookie, "PUT")).status).toBe(404);
    expect((await json("/api/integrations/gemini", { enabled: "no" }, alice.cookie, "PUT")).status).toBe(400);
    expect((await get("/api/integrations", "")).status).toBe(401);
  });
});

describe("PersonaMediaStore", () => {
  it("puts a persona's files under its own folder and refuses keys that leave it", async () => {
    const inner: MemoryStore = new MemoryStore("https://app.test/pub");
    const store: PersonaMediaStore = new PersonaMediaStore(inner, "t_abcdefghijklmnopqrstuv", false);
    expect(await store.put("results/a.jpg", new Uint8Array([1]))).toBe("results/a.jpg");
    expect([...inner.files.keys()]).toEqual(["results/t_abcdefghijklmnopqrstuv/a.jpg"]);
    expect(store.publicUrl("results/a.jpg")).toBe("https://app.test/pub/results/t_abcdefghijklmnopqrstuv/a.jpg");
    for (const bad of ["../x.jpg", "results/../../x", "results//x", "x.jpg", "results/a\\b", "results/%2e%2e"])
      await expect(store.read(bad)).rejects.toThrow("Bad file key");
  });

  it("keeps the owner's files where they always were, but not inside another persona's folder", async () => {
    const inner: MemoryStore = new MemoryStore();
    const owner: PersonaMediaStore = new PersonaMediaStore(inner, "owner", true);
    await owner.put("results/a.jpg", new Uint8Array([1]));
    expect([...inner.files.keys()]).toEqual(["results/a.jpg"]);
    await expect(owner.read("results/t_abcdefghijklmnopqrstuv/a.jpg")).rejects.toThrow("Bad file key");
    // macOS disks ignore case: T_… would open the persona's t_… folder.
    await expect(owner.read("results/T_ABCDEFGHIJKLMNOPQRSTUV/a.jpg")).rejects.toThrow("Bad file key");
  });
});
