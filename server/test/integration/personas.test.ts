import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { PERSONA_TABLES, PersonaEraser } from "@/app/persona-eraser";
import { USER_TABLES } from "@/modules/accounts/infra/persistence/user-repo-impl";
import { MEDIA_FOLDERS } from "@/modules/shared/domain/valueobject/media-folders";
import { CallLogRepoImpl } from "@/modules/shared/infra/persistence/call-log-repo-impl.ts";
import { loadMigrations, migrate } from "@/modules/shared/infra/persistence/sqlite-provider";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

type Persona = { id: string; name: string };
type AuthStatus = { personaId: string | null; personas: Persona[] };
type KeyView = { name: string; set: boolean; shared: boolean };

/** One browser: keeps its cookie; the page's persona header is only sent when a test gives one. */
class Browser {
  cookie: string = "";
  constructor(private app: Hono) {}
  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const res: Response = await this.app.request(path, {
      method,
      headers: { "Content-Type": "application/json", cookie: this.cookie, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    this.cookie = res.headers.get("set-cookie")?.split(";")[0] ?? this.cookie;
    return res;
  }
  async status(): Promise<AuthStatus> {
    return readJson(await this.send("GET", "/api/auth/status"));
  }
  async addPersona(name: string): Promise<string> {
    const res: Response = await this.send("POST", "/api/personas", { name });
    expect(res.status).toBe(200);
    return (await readJson<{ personaId: string }>(res)).personaId;
  }
  async keys(): Promise<Map<string, KeyView>> {
    const list: KeyView[] = await readJson(await this.send("GET", "/api/keys"));
    return new Map(list.map((key) => [key.name, key]));
  }
}

describe("personas: one login, several isolated workspaces", () => {
  let runtime: Runtime;
  let platform: Platform;
  let app: Hono;
  let alice: Browser;
  let first: string;

  async function register(email: string): Promise<Browser> {
    const browser: Browser = new Browser(app);
    expect((await browser.send("POST", "/api/auth/register", { email, password: "a password" })).status).toBe(200);
    return browser;
  }

  beforeEach(async () => {
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-personas-")));
    runtime = {
      ...(await localRuntime(config, ":memory:")),
      media: new MemoryStore(),
      mailer: new MemoryMailer(),
    };
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
    alice = await register("alice@example.com");
    first = (await alice.status()).personaId!;
  });

  it("makes a persona, opens it, and keeps its data apart", async () => {
    await alice.send("POST", "/api/sources", { kind: "account", name: "@first_only" });
    const second: string = await alice.addPersona("  Anna ");
    const status: AuthStatus = await alice.status();
    expect(status.personaId).toBe(second);
    expect(status.personas.map(({ id }) => id)).toEqual([first, second]);
    expect(status.personas[1]?.name).toBe("Anna");
    expect(await readJson(await alice.send("GET", "/api/sources"))).toEqual([]);
    expect((await alice.send("POST", `/api/personas/${first}/open`)).status).toBe(200);
    expect(await readJson<unknown[]>(await alice.send("GET", "/api/sources"))).toHaveLength(1);
  });

  it("migration 0028 gives every existing workspace to its user", () => {
    const db: DatabaseSync = new DatabaseSync(":memory:");
    const files: string[] = loadMigrations();
    for (const sql of files.slice(0, 27)) db.exec(sql);
    db.exec(`INSERT INTO tenants (id, name, keys_version, created_at) VALUES ('t_a', 'A', 0, 1), ('t_empty', 'E', 0, 1);
      INSERT INTO users (id, tenant_id, email, password_hash, created_at, updated_at) VALUES ('u_a', 't_a', 'a@example.com', 'x', 1, 1);`);
    for (const sql of files.slice(27)) db.exec(sql);
    const rows = db.prepare("SELECT id, user_id FROM personas ORDER BY id").all();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { id: "owner", user_id: null },
      { id: "t_a", user_id: "u_a" },
      { id: "t_empty", user_id: null },
    ]);
  });

  it("migration 0030 only changes names: every row stays as it was", () => {
    const db: DatabaseSync = new DatabaseSync(":memory:");
    const files: string[] = loadMigrations();
    for (const sql of files.slice(0, 29)) db.exec(sql);
    const tables = (): string[] =>
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all()
        .map((row) => String(row.name));
    const newName = (name: string): string =>
      name === "persona_media" ? "character_media" : name.replace("tenant", "persona");
    const rows = (table: string): string[] =>
      db
        .prepare(`SELECT * FROM ${table}`)
        .all()
        .map((row) => JSON.stringify(row).replaceAll('"tenant_id"', '"persona_id"'));
    for (const table of tables()) {
      const columns = db.prepare("SELECT name, type FROM pragma_table_info(?)").all(table);
      db.prepare(`INSERT INTO ${table} VALUES (${columns.map(() => "?").join(", ")})`).run(
        ...columns.map(({ name, type }) => (type === "TEXT" ? `${table}.${String(name)}` : 7)),
      );
    }
    const before: Map<string, string[]> = new Map(tables().map((table) => [newName(table), rows(table)]));
    for (const sql of files.slice(29, 30)) db.exec(sql);
    expect(new Map(tables().map((table) => [table, rows(table)]))).toEqual(before);
    const left = db.prepare("SELECT name FROM sqlite_master WHERE sql LIKE '%tenant%' OR name LIKE '%tenant%'").all();
    expect(left).toEqual([]);
  });

  it("a migration that fails half way leaves the local database as it was", async () => {
    const database = runtime.database;
    const version = async (): Promise<number> =>
      Number((await database.get("SELECT MAX(version) AS v FROM schema_version"))?.v);
    const before: number = await version();
    const broken: string = "ALTER TABLE personas RENAME TO half_done; ALTER TABLE no_such_table RENAME TO x;";
    await expect(migrate(database, [...loadMigrations(), broken])).rejects.toThrow("no_such_table");
    expect(await version()).toBe(before);
    expect(await database.get("SELECT COUNT(*) AS n FROM personas")).toMatchObject({ n: 2 });
  });

  it("migration 0037 gives every post Autopilot works on its slide", () => {
    const db: DatabaseSync = new DatabaseSync(":memory:");
    const files: string[] = loadMigrations();
    for (const sql of files.slice(0, 36)) db.exec(sql);
    db.exec(`INSERT INTO personas (id, name, created_at) VALUES ('t_a', 'A', 1);
      INSERT INTO autopilot_runs (persona_id, id, slot_at, media, status, step, candidate_id, image_id, video_id, score, problems, tries, failures, note, lease_until, created_at, updated_at)
      VALUES ('t_a', 'new', 1, 'photo', 'preparing', 'idea', NULL, NULL, NULL, NULL, '[]', 0, 0, '', 0, 1, 1),
        ('t_a', 'open', 2, 'photo', 'preparing', 'image', 'c1', NULL, NULL, NULL, '[]', 0, 0, '', 0, 1, 1),
        ('t_a', 'ready', 3, 'video', 'review', 'post', 'c2', 'frame', 'clip', 80, '["soft sound"]', 0, 0, '', 0, 1, 1);`);
    for (const sql of files.slice(36)) db.exec(sql);
    const rows = db.prepare("SELECT id, slides, problems FROM autopilot_runs ORDER BY id").all();
    expect(rows.map(({ id, slides, problems }) => [id, JSON.parse(String(slides)), problems])).toEqual([
      ["new", [], "[]"],
      ["open", [{ index: 0, media: "photo" }], "[]"],
      [
        "ready",
        [{ index: 0, media: "video", resultId: "clip", score: 80, problems: ["soft sound"], watermark: null }],
        "[]",
      ],
    ]);
  });

  it("still opens an API key that was saved before migration 0030", async () => {
    await runtime.database.run("INSERT INTO personas (id, name, created_at) VALUES ('t_saved_before', 'Old', 1)");
    await runtime.database.run(
      "INSERT INTO persona_keys (persona_id, name, value, updated_at) VALUES ('t_saved_before', 'GEMINI_API_KEY', ?, 1)",
      // Written by the version before the rename, with the tests' made-up secret.
      "v1.HBFJRKWFzTcF73Eu.j4FidI6z5w5yTYCGoQHmsQ4YyPYUQgbUTgvRqaK8J-i9_T4D9_Y",
    );
    expect(await platform.personaKeyService.values("t_saved_before")).toEqual({
      GEMINI_API_KEY: "made-up-key-0123456789",
    });
  });

  it("replaces the session on a switch, and the next login opens the last persona", async () => {
    const second: string = await alice.addPersona("Anna");
    const old: string = alice.cookie;
    await alice.send("POST", `/api/personas/${first}/open`);
    expect((await app.request("/api/sources", { headers: { cookie: old } })).status).toBe(401);
    await alice.send("POST", `/api/personas/${second}/open`);
    await alice.send("POST", "/api/auth/logout");
    await alice.send("POST", "/api/auth/login", { email: "alice@example.com", password: "a password" });
    expect((await alice.status()).personaId).toBe(second);
  });

  it("refuses a page that still shows another persona", async () => {
    const second: string = await alice.addPersona("Anna");
    const stale: Response = await alice.send(
      "POST",
      "/api/sources",
      { kind: "account", name: "@wrong" },
      { "x-persona": first },
    );
    expect(stale.status).toBe(409);
    expect(await readJson(stale)).toMatchObject({ code: "PERSONA_CHANGED" });
    expect(await readJson(await alice.send("GET", "/api/sources", undefined, { "x-persona": second }))).toEqual([]);
  });

  it("never opens or renames somebody else's persona", async () => {
    const bob: Browser = await register("bob@example.com");
    const before: AuthStatus = await alice.status();
    expect((await bob.send("POST", `/api/personas/${first}/open`)).status).toBe(404);
    expect((await bob.send("PATCH", `/api/personas/${first}`, { name: "Mine" })).status).toBe(404);
    expect((await bob.send("POST", "/api/personas/owner/open")).status).toBe(404);
    expect(await alice.status()).toEqual(before);
    expect((await bob.status()).personas).toHaveLength(1);
    // Even a session row that names a persona of somebody else does not open it.
    await runtime.database.run(
      "UPDATE sessions SET persona_id = ? WHERE user_id = (SELECT id FROM users WHERE email = 'bob@example.com')",
      first,
    );
    platform.accountService.forgetCachedSessions();
    expect((await bob.send("GET", "/api/sources")).status).toBe(401);
    const anonymous: Browser = new Browser(app);
    expect((await anonymous.send("POST", "/api/personas", { name: "x" })).status).toBe(401);
    expect(await anonymous.status()).toMatchObject({ personaId: null, personas: [] });
  });

  it("shares AI keys between the personas of one account, and never social ones", async () => {
    const bob: Browser = await register("bob@example.com");
    await alice.send("PUT", "/api/keys/GEMINI_API_KEY", { value: "gemini-key-number-one" });
    await alice.send("PUT", "/api/keys/META_PAGE_ID", { value: "111" });
    const second: string = await alice.addPersona("Anna");
    let keys: Map<string, KeyView> = await alice.keys();
    expect(keys.get("GEMINI_API_KEY")).toMatchObject({ set: true, shared: true });
    expect(keys.get("META_PAGE_ID")).toMatchObject({ set: false, shared: false });
    const geminiOf = async (id: string): Promise<string> => (await platform.personaContainer(id)).config.gemini.apiKey;
    // Changed in one persona: the other uses it at once.
    await alice.send("PUT", "/api/keys/GEMINI_API_KEY", { value: "gemini-key-number-two" });
    expect([await geminiOf(first), await geminiOf(second)]).toEqual(["gemini-key-number-two", "gemini-key-number-two"]);
    // Removed in one persona: gone in both. The first one's Page stays.
    await alice.send("DELETE", "/api/integrations/gemini/connection");
    expect([await geminiOf(first), await geminiOf(second)]).toEqual(["", ""]);
    await alice.send("POST", `/api/personas/${first}/open`);
    keys = await alice.keys();
    expect(keys.get("META_PAGE_ID")?.set).toBe(true);
    expect((await bob.keys()).get("GEMINI_API_KEY")?.set).toBe(false);
  });

  it("counts AI calls over all personas of the account, and only those", async () => {
    const bob: Browser = await register("bob@example.com");
    const second: string = await alice.addPersona("Anna");
    const calls = (id: string): CallLogRepoImpl => new CallLogRepoImpl(runtime.database, id);
    await calls(first).add("m", 100);
    await calls(second).add("m", 200);
    expect(await calls(second).count("m", 0)).toBe(2);
    expect(await calls(first).countAll(0)).toEqual({ m: 2 });
    expect(await calls(second).oldestSince("m", 0)).toBe(100);
    expect(await calls((await bob.status()).personaId!).count("m", 0)).toBe(0);
  });

  it("starts a persona with the providers and app settings of the open one", async () => {
    await alice.send("PUT", "/api/integrations/tiktok", { enabled: false });
    await alice.send("PUT", "/api/features/analytics", { providers: ["meta"] });
    await alice.send("PUT", "/api/settings/accountPage", { value: "25" });
    const from = await platform.personaContainer(first);
    const made = await platform.personaContainer(await alice.addPersona("Anna"));
    expect(made.integrations.enabled("tiktok")).toBe(false);
    expect(made.tuningService.values()).toEqual(from.tuningService.values());
    const analytics = (await made.integrations.features()).find(({ id }) => id === "analytics");
    expect(analytics?.providers.filter(({ used }) => used).map(({ id }) => id)).toEqual(["meta"]);
    expect(
      (await readJson<{ presets: unknown[] }>(await alice.send("GET", "/api/persona/library"))).presets,
    ).not.toEqual([]);
  });

  it("checks names and caps the number of personas", async () => {
    expect((await alice.send("POST", "/api/personas", { name: " " })).status).toBe(400);
    expect((await alice.send("POST", "/api/personas", { name: "x".repeat(81) })).status).toBe(400);
    expect((await alice.send("PATCH", `/api/personas/${first}`, { name: "Melita" })).status).toBe(200);
    expect((await alice.status()).personas[0]?.name).toBe("Melita");
    for (let i: number = 2; i <= 10; i++) await alice.addPersona(`Persona ${i}`);
    expect((await alice.send("POST", "/api/personas", { name: "One more" })).status).toBe(409);
    expect((await alice.status()).personas).toHaveLength(10);
  });

  it("gives every persona of the operator the server's setup details, but only the first the local tools", async () => {
    await platform.accountService.setOwnerAccount("owner@example.com", "a password");
    const owner: Browser = new Browser(app);
    await owner.send("POST", "/api/auth/login", { email: "owner@example.com", password: "a password" });
    expect((await owner.status()).personaId).toBe("owner");
    const second: string = await owner.addPersona("Second");
    expect((await platform.personaContainer(second)).operator).toBe(true);
    expect((await platform.personaContainer(second)).watermark).toBeNull();
    expect((await platform.personaContainer(first)).operator).toBe(false);
  });

  it("ends the user's other sessions on a password change, whichever persona they show", async () => {
    const second: string = await alice.addPersona("Anna");
    const phone: Browser = new Browser(app);
    await phone.send("POST", "/api/auth/login", { email: "alice@example.com", password: "a password" });
    await phone.send("POST", `/api/personas/${first}/open`);
    expect((await phone.send("GET", "/api/sources")).status).toBe(200);
    expect((await alice.status()).personaId).toBe(second);
    await alice.send("POST", "/api/auth/password", { current: "a password", next: "another password" });
    expect((await phone.send("GET", "/api/sources")).status).toBe(401);
    expect((await alice.send("GET", "/api/sources")).status).toBe(200);
  });

  describe("deleting one", () => {
    /** Tables with a persona_id that name the open persona or the deleted ones: not a persona's data. */
    const ACCOUNT_TABLES: string[] = ["deleted_personas", "sessions", "users"];

    async function personaTables(): Promise<string[]> {
      const rows = await runtime.database.all(
        `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
         WHERE m.type = 'table' AND c.name = 'persona_id' ORDER BY m.name`,
      );
      return rows.map((row) => String(row.name)).filter((name) => !ACCOUNT_TABLES.includes(name));
    }

    /** Unique over all personas, so every filled row needs its own. */
    const UNIQUE_COLUMNS: string[] = ["handle", "key_hash"];

    /** One row in every table and one file in every folder, whatever the columns are. */
    async function fill(personaId: string): Promise<void> {
      for (const table of await personaTables()) {
        const columns = await runtime.database.all("SELECT name, type FROM pragma_table_info(?)", table);
        const values = columns.map(({ name, type }) =>
          name === "persona_id" || UNIQUE_COLUMNS.includes(String(name))
            ? personaId
            : type === "TEXT"
              ? `fill-${String(name)}`
              : 1,
        );
        await runtime.database.run(
          `INSERT INTO ${table} (${columns.map(({ name }) => `"${String(name)}"`).join(", ")})
           VALUES (${columns.map(() => "?").join(", ")})`,
          ...values,
        );
      }
      for (const folder of MEDIA_FOLDERS)
        await runtime.media.put(`${folder}/${personaId}/fill.jpg`, new Uint8Array([1]));
    }

    async function rowCounts(personaId: string): Promise<Record<string, number>> {
      const counts: Record<string, number> = {};
      for (const table of await personaTables())
        counts[table] = Number(
          (await runtime.database.get(`SELECT COUNT(*) AS n FROM ${table} WHERE persona_id = ?`, personaId))?.n,
        );
      return counts;
    }

    const files = (personaId: string): string[] =>
      [...(runtime.media as MemoryStore).files.keys()].filter((key) => key.includes(`/${personaId}/`));
    const setStatus = (personaId: string, status: string): Promise<void> =>
      runtime.database.run("UPDATE studio_publications SET status = ? WHERE persona_id = ?", status, personaId);

    it("knows every table that holds a persona's data", async () => {
      expect(await personaTables()).toEqual(PERSONA_TABLES);
    });

    it("deletes all rows and files of that persona, and nothing of the others", async () => {
      const bob: Browser = await register("bob@example.com");
      const bobs: string = (await bob.status()).personaId!;
      await alice.send("PUT", "/api/keys/GEMINI_API_KEY", { value: "gemini-key-number-one" });
      const second: string = await alice.addPersona("Anna");
      await alice.send("POST", `/api/personas/${first}/open`);
      for (const id of [first, second, bobs]) await fill(id);
      const before = [await rowCounts(first), await rowCounts(bobs)];
      expect(Object.values(await rowCounts(second)).every((count) => count > 0)).toBe(true);

      expect((await alice.send("DELETE", `/api/personas/${second}`)).status).toBe(200);

      expect(Object.values(await rowCounts(second)).every((count) => count === 0)).toBe(true);
      expect(files(second)).toEqual([]);
      expect([await rowCounts(first), await rowCounts(bobs)]).toEqual(before);
      expect([files(first).length, files(bobs).length]).toEqual([MEDIA_FOLDERS.length, MEDIA_FOLDERS.length]);
      expect((await alice.status()).personas.map(({ id }) => id)).toEqual([first]);
      expect((await alice.keys()).get("GEMINI_API_KEY")?.set).toBe(true);
      expect((await alice.send("POST", `/api/personas/${second}/open`)).status).toBe(404);
      await expect(platform.personaContainer(second)).rejects.toThrow("Unknown persona");
    });

    it("refuses the open persona, somebody else's, an unknown one and the server's first one", async () => {
      const bob: Browser = await register("bob@example.com");
      const second: string = await alice.addPersona("Anna");
      expect((await alice.send("DELETE", `/api/personas/${second}`)).status).toBe(409);
      expect((await bob.send("DELETE", `/api/personas/${second}`)).status).toBe(404);
      expect((await bob.send("GET", `/api/personas/${second}/deletion`)).status).toBe(404);
      expect((await alice.send("DELETE", "/api/personas/t_nope")).status).toBe(404);
      expect((await new Browser(app).send("DELETE", `/api/personas/${second}`)).status).toBe(401);
      expect((await alice.status()).personas).toHaveLength(2);

      await platform.accountService.setOwnerAccount("owner@example.com", "a password");
      const owner: Browser = new Browser(app);
      await owner.send("POST", "/api/auth/login", { email: "owner@example.com", password: "a password" });
      await owner.addPersona("Second");
      const refused: Response = await owner.send("DELETE", "/api/personas/owner");
      expect(refused.status).toBe(409);
      expect(await readJson(refused)).toMatchObject({ error: expect.stringContaining("server's first persona") });
      await expect(new PersonaEraser(runtime.database, runtime.media).erase("owner")).rejects.toThrow();
      await expect(new PersonaEraser(runtime.database, runtime.media).erase("")).rejects.toThrow();
    });

    it("tells how many scheduled posts would not go out, and waits for a post that is going out", async () => {
      const second: string = await alice.addPersona("Anna");
      await alice.send("POST", `/api/personas/${first}/open`);
      expect(await readJson(await alice.send("GET", `/api/personas/${second}/deletion`))).toEqual({
        scheduledPosts: 0,
      });
      await fill(second);
      await setStatus(second, "scheduled");
      expect(await readJson(await alice.send("GET", `/api/personas/${second}/deletion`))).toEqual({
        scheduledPosts: 1,
      });
      await setStatus(second, "publishing");
      expect((await alice.send("DELETE", `/api/personas/${second}`)).status).toBe(409);
      expect((await rowCounts(second)).studio_publications).toBe(1);
    });

    it("moves other devices and the next login to the persona that stays", async () => {
      const second: string = await alice.addPersona("Anna");
      const phone: Browser = new Browser(app);
      await phone.send("POST", "/api/auth/login", { email: "alice@example.com", password: "a password" });
      expect((await phone.status()).personaId).toBe(second);
      // The laptop opens the first one; the login after this would still open Anna.
      await alice.send("POST", `/api/personas/${first}/open`);
      await runtime.database.run("UPDATE users SET persona_id = ?", second);
      expect((await alice.send("DELETE", `/api/personas/${second}`)).status).toBe(200);
      expect((await phone.status()).personaId).toBe(first);
      const tablet: Browser = new Browser(app);
      await tablet.send("POST", "/api/auth/login", { email: "alice@example.com", password: "a password" });
      expect((await tablet.status()).personaId).toBe(first);
    });

    it("keeps one persona when two devices delete each other's", async () => {
      const second: string = await alice.addPersona("Anna");
      const { personasService } = platform;
      const userId: string = String(
        (await runtime.database.get("SELECT user_id FROM personas WHERE id = ?", first))?.user_id,
      );
      await personasService.remove(userId, first, second);
      await expect(personasService.remove(userId, second, first)).rejects.toThrow("Unknown persona");
      expect((await personasService.list(userId)).map(({ id }) => id)).toEqual([first]);
    });

    it("finishes hourly what failed or was written late, and stops watching after a day", async () => {
      const second: string = await alice.addPersona("Anna");
      await alice.send("POST", `/api/personas/${first}/open`);
      await fill(second);
      const media: MemoryStore = runtime.media as MemoryStore;
      const failing = vi.spyOn(media, "removeFolder").mockRejectedValue(new Error("storage is down"));
      expect((await alice.send("DELETE", `/api/personas/${second}`)).status).toBe(200);
      expect(files(second)).not.toEqual([]);
      failing.mockRestore();
      await fill(second); // a job that was still running
      await platform.housekeeping();
      expect(files(second)).toEqual([]);
      expect(Object.values(await rowCounts(second)).every((count) => count === 0)).toBe(true);
      const watched = async (): Promise<number> =>
        (await runtime.database.all("SELECT persona_id FROM deleted_personas")).length;
      expect(await watched()).toBe(1);
      await runtime.database.run("UPDATE deleted_personas SET deleted_at = 1");
      await platform.housekeeping();
      expect(await watched()).toBe(0);
    });

    describe("the whole account", () => {
      const PASSWORD = { password: "a password" };
      const remove = (browser: Browser, body: object = PASSWORD): Promise<Response> =>
        browser.send("POST", "/api/auth/account/delete", body);

      it("knows every table that belongs to a user", async () => {
        const tables = await runtime.database.all(
          `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
           WHERE m.type = 'table' AND c.name = 'user_id' ORDER BY m.name`,
        );
        expect(tables.map(({ name }) => String(name))).toEqual(USER_TABLES);
      });

      it("deletes login, personas, rows and files, and nothing of anybody else", async () => {
        const bob: Browser = await register("bob@example.com");
        const bobs: string = (await bob.status()).personaId!;
        const second: string = await alice.addPersona("Anna");
        for (const id of [first, second, bobs]) await fill(id);
        const before = await rowCounts(bobs);
        const phone: Browser = new Browser(app);
        await phone.send("POST", "/api/auth/login", { email: "alice@example.com", ...PASSWORD });
        await setStatus(first, "scheduled");
        expect(await readJson(await alice.send("GET", "/api/auth/account/deletion"))).toEqual({
          personas: ["alice", "Anna"],
          scheduledPosts: 1,
          asksCode: false,
        });

        expect((await remove(alice, { password: "wrong password" })).status).toBe(400);
        expect((await alice.status()).personas).toHaveLength(2);
        expect((await remove(alice)).status).toBe(200);

        for (const id of [first, second]) {
          expect(Object.values(await rowCounts(id)).every((count) => count === 0)).toBe(true);
          expect(files(id)).toEqual([]);
        }
        const users = await runtime.database.all("SELECT email FROM users");
        expect(users.map(({ email }) => email)).toEqual(["bob@example.com"]);
        expect(
          await runtime.database.all("SELECT id FROM sessions WHERE user_id NOT IN (SELECT id FROM users)"),
        ).toEqual([]);
        expect((await phone.status()).personaId).toBeNull();
        expect((await phone.send("POST", "/api/auth/login", { email: "alice@example.com", ...PASSWORD })).status).toBe(
          401,
        );
        expect([await rowCounts(bobs), files(bobs).length]).toEqual([before, MEDIA_FOLDERS.length]);
        expect((runtime.mailer as MemoryMailer).sent.at(-1)).toMatchObject({
          to: "alice@example.com",
          subject: "Your AI Persona account was deleted",
        });
        // The email is free again, and the new account starts empty.
        expect((await (await register("alice@example.com")).status()).personas).toHaveLength(1);
      });

      it("waits for a post that is going out, and keeps the account that runs the server", async () => {
        await fill(first);
        await setStatus(first, "publishing");
        expect((await remove(alice)).status).toBe(409);
        await platform.accountService.setOwnerAccount("owner@example.com", "a password");
        const owner: Browser = new Browser(app);
        await owner.send("POST", "/api/auth/login", { email: "owner@example.com", ...PASSWORD });
        expect((await owner.send("GET", "/api/auth/account/deletion")).status).toBe(409);
        expect((await remove(owner)).status).toBe(409);
        expect((await owner.status()).personaId).toBe("owner");
        expect((await remove(new Browser(app))).status).toBe(401);
      });
    });
  });
});
