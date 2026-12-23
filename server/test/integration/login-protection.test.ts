import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import { REQUEST_LIMIT, USER_REQUEST_LIMIT } from "@/app/request-limit";
import type { Runtime } from "@/app/runtime";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

const MINUTE = 60_000;
const EMAIL = "alice@example.com";
const PASSWORD = "alice password";

/** What an authenticator app shows for a secret now (written apart from the app's own code, to check it). */
function codeFor(secret: string): string {
  const bits: string = [...secret]
    .map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const counter: Buffer = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac: Buffer = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2))))
    .update(counter)
    .digest();
  const at: number = mac[19]! & 0xf;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** A browser: keeps its cookies, and sends its address in a header the test runtime reads. */
class Browser {
  readonly cookies: Map<string, string> = new Map();
  constructor(
    private app: Hono,
    private ip: string,
  ) {}
  async send(method: string, path: string, body?: unknown): Promise<Response> {
    const response: Response = await this.app.request(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        "Content-Type": "application/json",
        "x-test-ip": this.ip,
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      },
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at: number = pair.indexOf("=");
      if (/max-age=0/i.test(line)) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }
  login(password: string = PASSWORD, email: string = EMAIL): Promise<Response> {
    return this.send("POST", "/api/auth/login", { email, password });
  }
  async loggedIn(): Promise<boolean> {
    return (await this.send("GET", "/api/sources")).status === 200;
  }
}

describe("login protection", () => {
  let platform: Platform;
  let runtime: Runtime;
  let app: Hono;
  let alice: Browser;
  const mailer: MemoryMailer = new MemoryMailer();

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 24, 12) });
    mailer.sent.length = 0;
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-login-")));
    runtime = {
      ...(await localRuntime(config, ":memory:")),
      logSinks: [],
      passwordRounds: 1000,
      media: new MemoryStore(),
      mailer,
      clientIp: (ctx) => ctx.req.header("x-test-ip") ?? null,
    };
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
    alice = new Browser(app, "198.51.100.1");
    expect((await alice.send("POST", "/api/auth/register", { email: EMAIL, password: PASSWORD })).status).toBe(200);
  });
  afterEach(() => void vi.useRealTimers());

  const wait = (ms: number): void => void vi.setSystemTime(Date.now() + ms);

  it("locks out who guesses, for longer each time, but not a browser that logged in before", async () => {
    const stranger: Browser = new Browser(app, "203.0.113.9");
    for (let i: number = 0; i < 5; i++) expect((await stranger.login("wrong")).status).toBe(401);
    expect((await stranger.login()).status).toBe(429);
    await alice.send("POST", "/api/auth/logout");
    expect((await alice.login()).status).toBe(200);
    wait(MINUTE);
    expect((await stranger.login("wrong")).status).toBe(401);
    wait(MINUTE);
    expect((await stranger.login()).status).toBe(429); // two minutes now
    wait(MINUTE);
    expect((await stranger.login()).status).toBe(200);
  });

  it("counts guesses sent at once, one by one", async () => {
    const stranger: Browser = new Browser(app, "203.0.113.9");
    const answers: number[] = await Promise.all(
      Array.from({ length: 20 }, async () => (await stranger.login("wrong")).status),
    );
    expect(answers.filter((status) => status === 401)).toHaveLength(5);
    expect(answers.filter((status) => status === 429)).toHaveLength(15);
  });

  it("answers the same for an email without an account", async () => {
    const stranger: Browser = new Browser(app, "203.0.113.9");
    for (let i: number = 0; i < 5; i++) {
      const answer: Response = await stranger.login("wrong", "nobody@example.com");
      expect([answer.status, await answer.json()]).toEqual([401, { error: "Wrong email or password" }]);
    }
    expect((await stranger.login("wrong", "nobody@example.com")).status).toBe(429);
  });

  it("slows down one network that tries many accounts, and no other network", async () => {
    const stranger: Browser = new Browser(app, "203.0.113.9");
    for (let i: number = 0; i < 50; i++)
      expect((await stranger.login("wrong", `user${i}@example.com`)).status).toBe(401);
    expect((await stranger.login("wrong", "one-more@example.com")).status).toBe(429);
    expect((await new Browser(app, "203.0.113.10").login()).status).toBe(200);
  });

  it("limits new accounts per network", async () => {
    const stranger: Browser = new Browser(app, "203.0.113.9");
    const statuses: number[] = [];
    for (let i: number = 0; i < 11; i++)
      statuses.push(
        (await stranger.send("POST", "/api/auth/register", { email: `new${i}@example.com`, password: PASSWORD }))
          .status,
      );
    expect(statuses).toEqual([...Array<number>(10).fill(200), 429]);
  });

  it("limits guesses of the current password in a session, and refuses easy passwords", async () => {
    const change = async (current: string, next: string): Promise<number> =>
      (await alice.send("POST", "/api/auth/password", { current, next })).status;
    expect(await change(PASSWORD, "password123")).toBe(400);
    for (let i: number = 0; i < 5; i++) expect(await change("wrong", "a new password")).toBe(400);
    expect(await change(PASSWORD, "a new password")).toBe(429);
    wait(MINUTE);
    expect(await change(PASSWORD, "a new password")).toBe(200);
    expect(mailer.sent.at(-1)?.subject).toBe("Your AI Persona password was changed");
  });

  it("logs out the other devices", async () => {
    const phone: Browser = new Browser(app, "198.51.100.2");
    await phone.login();
    expect(await phone.loggedIn()).toBe(true);
    expect((await alice.send("POST", "/api/auth/logout-others")).status).toBe(200);
    expect([await phone.loggedIn(), await alice.loggedIn()]).toEqual([false, true]);
  });

  it("refuses a huge login request", async () => {
    expect((await alice.login("x".repeat(20_000))).status).toBe(413);
  });

  describe("with two-factor login", () => {
    let secret: string;
    let recoveryCodes: string[];
    let phone: Browser;
    const startLogin = async (browser: Browser): Promise<string> => {
      const answer: { ok: boolean; challenge: string } = await readJson(await browser.login());
      expect(answer.ok).toBe(false);
      return answer.challenge;
    };
    const sendCode = (browser: Browser, challenge: string, code: string): Promise<Response> =>
      browser.send("POST", "/api/auth/login/code", { challenge, code });

    beforeEach(async () => {
      phone = new Browser(app, "198.51.100.2");
      await phone.login();
      expect((await alice.send("POST", "/api/auth/two-factor/setup", { password: "wrong" })).status).toBe(400);
      const setup: { secret: string; uri: string } = await readJson(
        await alice.send("POST", "/api/auth/two-factor/setup", { password: PASSWORD }),
      );
      secret = setup.secret;
      expect(setup.uri).toContain(`secret=${secret}`);
      // Not on yet: a setup that was never finished must not lock anybody out.
      expect((await readJson(await new Browser(app, "198.51.100.3").login())).ok).toBe(true);
      const enabled: Response = await alice.send("POST", "/api/auth/two-factor/enable", {
        code: codeFor(secret),
      });
      ({ recoveryCodes } = await readJson<{ recoveryCodes: string[] }>(enabled));
      expect(recoveryCodes).toHaveLength(10);
    });

    it("asks for a code after the password, takes each code once, and ends the other sessions", async () => {
      expect([await phone.loggedIn(), await alice.loggedIn()]).toEqual([false, true]);
      const challenge: string = await startLogin(phone);
      expect(await phone.loggedIn()).toBe(false);
      // The code that turned it on was used already.
      expect((await sendCode(phone, challenge, codeFor(secret))).status).toBe(400);
      wait(30_000);
      const code: string = codeFor(secret);
      expect((await sendCode(phone, challenge, code)).status).toBe(200);
      expect(await phone.loggedIn()).toBe(true);
      expect((await sendCode(phone, challenge, code)).status).toBe(401);
      expect((await sendCode(phone, await startLogin(phone), code)).status).toBe(400);
    });

    it("keeps no secret or recovery code readable in the database", async () => {
      const rows: string = JSON.stringify([
        await runtime.database.all("SELECT * FROM user_two_factor"),
        await runtime.database.all("SELECT * FROM user_recovery_codes"),
        await runtime.database.all("SELECT * FROM auth_throttles"),
      ]);
      for (const text of [secret, recoveryCodes[0]!, recoveryCodes[0]!.replace("-", ""), EMAIL])
        expect(rows).not.toContain(text);
    });

    it("takes a recovery code once, typed in any way", async () => {
      const typed: string = recoveryCodes[0]!.toLowerCase().replace("-", " ");
      expect((await sendCode(phone, await startLogin(phone), typed)).status).toBe(200);
      expect(await readJson(await phone.send("GET", "/api/auth/two-factor"))).toEqual({
        enabled: true,
        recoveryCodesLeft: 9,
      });
      expect((await sendCode(phone, await startLogin(phone), typed)).status).toBe(400);
    });

    it("locks after 5 wrong codes, also over several logins; a login waits 10 minutes for its code", async () => {
      const stranger: Browser = new Browser(app, "203.0.113.9");
      for (let i: number = 0; i < 5; i++)
        expect((await sendCode(stranger, await startLogin(stranger), "000000")).status).toBe(400);
      expect((await sendCode(stranger, await startLogin(stranger), recoveryCodes[0]!)).status).toBe(429);
      const challenge: string = await startLogin(phone);
      wait(10 * MINUTE);
      expect((await sendCode(phone, challenge, recoveryCodes[0]!)).status).toBe(401);
    });

    it("is turned off, or gets new recovery codes, only with password and code", async () => {
      const send = (path: string, password: string, code: string): Promise<Response> =>
        alice.send("POST", `/api/auth/two-factor/${path}`, { password, code });
      expect((await send("disable", "wrong", recoveryCodes[0]!)).status).toBe(400);
      expect((await send("disable", PASSWORD, "000000")).status).toBe(400);
      const renewed: { recoveryCodes: string[] } = await readJson(
        await send("recovery-codes", PASSWORD, recoveryCodes[0]!),
      );
      expect((await send("disable", PASSWORD, recoveryCodes[1]!)).status).toBe(400);
      expect((await alice.send("POST", "/api/auth/two-factor/setup", { password: PASSWORD })).status).toBe(409);
      expect((await send("disable", PASSWORD, renewed.recoveryCodes[0]!)).status).toBe(200);
      expect((await readJson(await phone.login())).ok).toBe(true);
      expect(mailer.sent.map(({ subject }) => subject).filter((subject) => !subject.startsWith("New login"))).toEqual([
        "Two-factor login is on",
        "Two-factor login is off",
      ]);
    });

    it("deletes the account only with password and code", async () => {
      const remove = (body: object): Promise<Response> => alice.send("POST", "/api/auth/account/delete", body);
      expect(await readJson(await alice.send("GET", "/api/auth/account/deletion"))).toMatchObject({ asksCode: true });
      expect((await remove({ password: PASSWORD })).status).toBe(400);
      expect((await remove({ password: PASSWORD, code: "000000" })).status).toBe(400);
      expect(await alice.loggedIn()).toBe(true);
      expect((await remove({ password: PASSWORD, code: recoveryCodes[0] })).status).toBe(200);
      expect(await alice.loggedIn()).toBe(false);
      expect(await runtime.database.all("SELECT user_id FROM user_recovery_codes")).toEqual([]);
    });

    it("still asks for the code after a password reset", async () => {
      await phone.send("POST", "/api/auth/forgot", { email: EMAIL });
      const token: string = decodeURIComponent(/#reset-password\/(\S+)/.exec(mailer.sent.at(-1)!.text)![1]!);
      await phone.send("POST", "/api/auth/reset", { token, password: "a new password" });
      expect((await readJson(await phone.login("a new password"))).ok).toBe(false);
    });

    it("is turned off by the server command, so the operator can always get back in", async () => {
      await platform.accountService.setOwnerAccount("owner@example.com", "owner password");
      await runtime.database.run("UPDATE user_two_factor SET user_id = 'u_owner'");
      const owner: Browser = new Browser(app, "198.51.100.4");
      expect((await readJson(await owner.login("owner password", "owner@example.com"))).ok).toBe(false);
      await platform.accountService.setOwnerAccount("owner@example.com", "another password");
      expect((await readJson(await owner.login("another password", "owner@example.com"))).ok).toBe(true);
    });
  });

  it("refuses a flood from one network before anything else runs, and no other network", async () => {
    const flooder: Browser = new Browser(app, "203.0.113.9");
    for (let i: number = 0; i < REQUEST_LIMIT.requests; i++) await flooder.send("GET", "/media/results/a.jpg");
    const refused: Response = await flooder.send("GET", "/api/health");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await new Browser(app, "203.0.113.10").send("GET", "/api/health")).status).toBe(200);
    wait(MINUTE);
    expect((await flooder.send("GET", "/api/health")).status).toBe(200);
  });

  it("lets one login send 50 API requests a minute, and leaves the user's other devices alone", async () => {
    const laptop: Browser = new Browser(app, "203.0.113.9");
    await laptop.login();
    for (let i: number = 0; i < USER_REQUEST_LIMIT.requests; i++) expect(await laptop.loggedIn()).toBe(true);
    const refused: Response = await laptop.send("GET", "/api/sources");
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "60"]);
    expect(await alice.loggedIn()).toBe(true);
    wait(MINUTE);
    expect(await laptop.loggedIn()).toBe(true);
  });

  describe("emails about new devices", () => {
    const subjects = (): string[] => mailer.sent.map(({ subject }) => subject);

    it("tells the user about a login from an unknown browser, once per browser", async () => {
      await alice.send("POST", "/api/auth/logout");
      await alice.login();
      expect(subjects()).toEqual([]);
      const laptop: Browser = new Browser(app, "203.0.113.9");
      await laptop.login("wrong");
      expect(subjects()).toEqual([]);
      await laptop.login();
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]).toMatchObject({ to: EMAIL, subject: "New login to your AI Persona account" });
      expect(mailer.sent[0]?.text).toContain("Time: 2026-12-24 12:00 UTC");
      expect(mailer.sent[0]?.text).toContain("IP address: 203.0.113.9");
      await laptop.login();
      expect(mailer.sent).toHaveLength(1);
    });

    it("does not fill the mailbox", async () => {
      for (let i: number = 0; i < 15; i++) expect((await new Browser(app, `203.0.113.${i}`).login()).status).toBe(200);
      expect(mailer.sent).toHaveLength(10);
    });
  });

  it("forgets what expired in the hourly cleanup", async () => {
    await new Browser(app, "203.0.113.9").login("wrong");
    const rows = async (): Promise<number> =>
      (await runtime.database.all("SELECT id FROM auth_throttles UNION ALL SELECT id FROM login_challenges")).length;
    expect(await rows()).toBeGreaterThan(0);
    wait(25 * 60 * MINUTE);
    await platform.housekeeping();
    expect(await rows()).toBe(0);
  });
});
