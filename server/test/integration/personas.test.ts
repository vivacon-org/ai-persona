import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { CallLogRepoImpl } from "@/modules/shared/infra/persistence/call-log-repo-impl.ts";
import { loadMigrations } from "@/modules/shared/infra/persistence/sqlite-provider";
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
    const rows = db.prepare("SELECT id, user_id FROM tenants ORDER BY id").all();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { id: "owner", user_id: null },
      { id: "t_a", user_id: "u_a" },
      { id: "t_empty", user_id: null },
    ]);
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
    // Even a session row that names a tenant of somebody else does not open it.
    await runtime.database.run(
      "UPDATE sessions SET tenant_id = ? WHERE user_id = (SELECT id FROM users WHERE email = 'bob@example.com')",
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
    const geminiOf = async (id: string): Promise<string> => (await platform.tenantContainer(id)).config.gemini.apiKey;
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
    const from = await platform.tenantContainer(first);
    const made = await platform.tenantContainer(await alice.addPersona("Anna"));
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
    expect((await platform.tenantContainer(second)).operator).toBe(true);
    expect((await platform.tenantContainer(second)).watermark).toBeNull();
    expect((await platform.tenantContainer(first)).operator).toBe(false);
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
});
