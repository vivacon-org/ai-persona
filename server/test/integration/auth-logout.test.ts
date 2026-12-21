import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { Auth, authRoutes, SESSION_COOKIE } from "@/modules/settings";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";

const ROUNDS: number = 1_000;
const PASSWORD: string = "correct horse";

/** In-memory settings table shared by several Auth instances, like D1 shared by several Cloudflare isolates. */
function memorySettings(): SettingsRepo & { rows: Map<string, string> } {
  const rows: Map<string, string> = new Map();
  return {
    rows,
    get: async (key: string) => rows.get(key) ?? null,
    set: async (key: string, value: string) => void rows.set(key, value),
    delete: async (key: string) => void rows.delete(key),
    list: async (prefix: string) => Object.fromEntries([...rows].filter(([key]) => key.startsWith(prefix))),
  };
}

async function setup(): Promise<{ repo: SettingsRepo & { rows: Map<string, string> }; clock: { now: number } }> {
  const repo: SettingsRepo & { rows: Map<string, string> } = memorySettings();
  const clock: { now: number } = { now: 1_700_000_000_000 };
  await new Auth(repo, "secret", () => clock.now, ROUNDS).setAccount("owner@example.com", PASSWORD);
  return { repo, clock };
}

describe("logout revokes sessions", () => {
  it("makes the logged-out cookie and every copy or sibling cookie invalid; a new login works", async () => {
    const { repo, clock }: Awaited<ReturnType<typeof setup>> = await setup();
    const auth: Auth = new Auth(repo, "secret", () => clock.now, ROUNDS);
    const cookie: string = await auth.login("owner@example.com", PASSWORD);
    clock.now += 1;
    const otherDevice: string = await auth.login("owner@example.com", PASSWORD);
    expect(await auth.check(cookie)).toBe(true);
    expect(await auth.check(otherDevice)).toBe(true);

    await auth.logout(cookie);
    expect(repo.rows.get("auth.sessionEpoch")).toBeTruthy();
    expect(await auth.check(cookie)).toBe(false);
    expect(await auth.check(otherDevice)).toBe(false);

    const fresh: string = await auth.login("owner@example.com", PASSWORD);
    expect(await auth.check(fresh)).toBe(true);
    await auth.logout(fresh);
    expect(await auth.check(fresh)).toBe(false);
  });

  it("does nothing for a caller without a valid session", async () => {
    const { repo, clock }: Awaited<ReturnType<typeof setup>> = await setup();
    const auth: Auth = new Auth(repo, "secret", () => clock.now, ROUNDS);
    const cookie: string = await auth.login("owner@example.com", PASSWORD);
    await auth.logout(undefined);
    await auth.logout("9999999999999.abc.def");
    expect(repo.rows.has("auth.sessionEpoch")).toBe(false);
    expect(await auth.check(cookie)).toBe(true);
  });

  it("keeps cookies issued before any logout valid (no epoch stored yet)", async () => {
    const { repo, clock }: Awaited<ReturnType<typeof setup>> = await setup();
    const cookie: string = await new Auth(repo, "secret", () => clock.now, ROUNDS).login("owner@example.com", PASSWORD);
    expect(repo.rows.has("auth.sessionEpoch")).toBe(false);
    expect(await new Auth(repo, "secret", () => clock.now, ROUNDS).check(cookie)).toBe(true);
  });

  it("another isolate may accept a revoked cookie from its cache for at most 60 s", async () => {
    const { repo, clock }: Awaited<ReturnType<typeof setup>> = await setup();
    const isolateA: Auth = new Auth(repo, "secret", () => clock.now, ROUNDS);
    const isolateB: Auth = new Auth(repo, "secret", () => clock.now, ROUNDS);
    const cookie: string = await isolateA.login("owner@example.com", PASSWORD);
    expect(await isolateB.check(cookie)).toBe(true); // now cached in B
    await isolateA.logout(cookie);
    expect(await isolateA.check(cookie)).toBe(false);
    expect(await isolateB.check(cookie)).toBe(true);
    clock.now += 60_000;
    expect(await isolateB.check(cookie)).toBe(false);
  });

  it("POST /api/auth/logout revokes the session server-side, not only the browser cookie", async () => {
    const { repo }: Awaited<ReturnType<typeof setup>> = await setup();
    const app: Hono = new Hono();
    authRoutes(app, { authService: new Auth(repo, "secret", Date.now, ROUNDS) });
    app.get("/api/ping", (ctx) => ctx.json({ ok: true }));
    const login: Response = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: PASSWORD }),
      headers: { "Content-Type": "application/json" },
    });
    const cookie: string = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookie.startsWith(SESSION_COOKIE + "=")).toBe(true);
    expect((await app.request("/api/ping", { headers: { cookie } })).status).toBe(200);

    const logout: Response = await app.request("/api/auth/logout", { method: "POST", headers: { cookie } });
    expect(logout.status).toBe(200);
    expect(logout.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    // the copied cookie no longer works
    expect((await app.request("/api/ping", { headers: { cookie } })).status).toBe(401);
  });
});
