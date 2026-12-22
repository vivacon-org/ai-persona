import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { testContainer, testPlatform } from "../support/test-platform";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import type { SocialOAuth, SocialConnection } from "@/modules/settings/infra/client/social-oauth";
import { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";
import { isGrantRejection } from "@/modules/shared/infra/client/grant-rejection";
import { YoutubeClientImpl } from "@/plugins/youtube/youtube-client-impl";
import { configFrom } from "@/modules/shared/infra/config/config";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { readJson, testConfig } from "../support/helpers";
import { linkedTiktok, socialOAuth } from "../support/social-oauth";

describe("social account linking", () => {
  const origin: string = "https://persona.example";
  const provider: string = "tiktok";
  it("links TikTok only from the initiating session and stores encrypted credentials", async () => {
    const prefix: string = `${origin}/api/connections`;
    const endpoint: string = `${prefix}/${provider}`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-oauth-")));
    config.socialOAuth[provider] = {
      clientId: "client",
      clientSecret: "secret",
      redirectUri: `${endpoint}/callback`,
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const container: Container = testContainer(config, runtime);
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "provider-access",
          refresh_token: "provider-refresh",
          scope: "user.info.basic,video.list",
          expires_in: 3600,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { user: { open_id: "account-id", display_name: "Test Account" } } }),
      );
    container.socialOAuthService = socialOAuth(settingsRepo, config, fetcher);
    await testPlatform(container).accountService.setOwnerAccount("owner@example.com", "correct horse");
    const app: Hono = makeApp(testPlatform(container));
    const session: string =
      "aip_session=" +
      (await testPlatform(container).accountService.login("owner@example.com", "correct horse")).session!.token;
    expect((await app.request(prefix)).status).toBe(401);
    expect(
      (
        await app.request(`${endpoint}/start`, {
          method: "POST",
          headers: { cookie: session, origin: "https://elsewhere.example" },
        })
      ).status,
    ).toBe(403);
    const started: Response = await app.request(`${endpoint}/start`, {
      method: "POST",
      headers: { cookie: session, origin },
    });
    expect(started.status).toBe(200);
    const authorization: URL = new URL((await readJson<{ url: string }>(started)).url);
    const state: string = authorization.searchParams.get("state") ?? "";
    expect(state.length).toBeGreaterThan(30);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${endpoint}/callback`);
    expect(authorization.searchParams.get("scope")).toBe("user.info.basic,video.list");
    expect(authorization.hostname).toBe("www.tiktok.com");
    const stateCookie: string = started.headers.get("set-cookie")?.split(";")[0] ?? "";
    const headers: Record<string, string> = { cookie: `${session}; ${stateCookie}` };
    const wrongState: Response = await app.request(`${endpoint}/callback?code=test&state=wrong`, { headers });
    expect(wrongState.headers.get("location")).toBe("/?connection=expired#setup");
    expect(fetcher).not.toHaveBeenCalled();
    const linked: Response = await app.request(`${endpoint}/callback?code=test&state=${state}`, { headers });
    expect(linked.headers.get("location")).toBe("/?connection=linked#setup");
    const form: URLSearchParams = fetcher.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(form.get("client_key")).toBe("client");
    expect(form.get("code")).toBe("test");
    expect(form.has("code_verifier")).toBe(false);
    expect(fetcher.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: "Bearer provider-access" });
    const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
    expect(await linkedTiktok(container.socialOAuthService).canReadVideos()).toBe(true);
    expect(await linkedTiktok(container.socialOAuthService).videoAccess()).toBe("provider-access");
    expect(stored).toContain('"grant":"v2.');
    expect(stored).not.toMatch(/provider-(access|refresh)/);
    const status: SocialConnection[] = await readJson(await app.request(prefix, { headers }));
    expect(status).toEqual([
      {
        provider,
        callbackUrl: `${endpoint}/callback`,
        configured: true,
        canRemove: true,
        account: { id: "account-id", name: "Test Account" },
        error: null,
      },
      {
        provider: "youtube",
        callbackUrl: `${prefix}/youtube/callback`,
        configured: false,
        canRemove: false,
        account: null,
        error: null,
      },
      {
        provider: "meta",
        callbackUrl: `${prefix}/meta/callback`,
        configured: false,
        canRemove: false,
        account: null,
        error: null,
      },
    ]);
    // No Google OAuth client on this server: YouTube cannot be linked (personas can still paste their own keys).
    expect((await app.request(`${prefix}/youtube/start`, { method: "POST", headers })).status).toBe(503);
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(200);
    expect(await settingsRepo.get(`connection.${provider}`)).toBeNull();
  });

  it("refreshes an expired linked grant and stores only the rotated, encrypted token", async () => {
    const endpoint: string = `${origin}/api/connections/${provider}`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-token-")));
    config.socialOAuth[provider] = { clientId: "client", clientSecret: "secret", redirectUri: `${endpoint}/callback` };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "first-access",
          refresh_token: "first-refresh",
          scope: "user.info.basic,video.list",
          expires_in: 0,
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: { user: { open_id: "account-id", display_name: "Test Account" } } }))
      .mockResolvedValueOnce(Response.json({ access_token: "second-access", refresh_token: "second-refresh" }));
    const oauth: SocialOAuth = socialOAuth(settingsRepo, config, fetcher);
    await oauth.connect(provider, "code", "state-1");

    const lockKey: string = `lock.connection.${provider}`;
    const lock: string = (await settingsRepo.claim(lockKey, 60_000)) ?? "";
    await expect(linkedTiktok(oauth).videoAccess()).rejects.toThrow(/already in progress/);
    await settingsRepo.release(lockKey, lock);

    expect(await linkedTiktok(oauth).videoAccess()).toBe("second-access");
    const refresh: URLSearchParams = fetcher.mock.calls[2]?.[1]?.body as URLSearchParams;
    expect(refresh.get("grant_type")).toBe("refresh_token");
    expect(refresh.get("refresh_token")).toBe("first-refresh");
    const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
    expect(stored).not.toMatch(/first-|second-/);
    expect(await linkedTiktok(oauth).canReadVideos()).toBe(true);
  });

  it("links a YouTube channel through Google OAuth and uses it when the persona has no YouTube keys", async () => {
    const endpoint: string = `${origin}/api/connections/youtube`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-youtube-")));
    config.socialOAuth.youtube = {
      clientId: "google-client",
      clientSecret: "secret",
      redirectUri: `${endpoint}/callback`,
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ access_token: "g-access", refresh_token: "g-refresh", scope: "yt", expires_in: 0 }),
      )
      .mockResolvedValueOnce(Response.json({ items: [{ id: "UC123", snippet: { title: "My Channel" } }] }))
      // Google's refresh response carries no refresh token: the saved one stays.
      .mockResolvedValueOnce(Response.json({ access_token: "g-access-2", expires_in: 3600 }));
    const oauth: SocialOAuth = socialOAuth(settingsRepo, config, fetcher);

    const authorization: URL = new URL(await oauth.authorize("youtube", "state-1"));
    expect(authorization.origin).toBe("https://accounts.google.com");
    expect(authorization.searchParams.get("client_id")).toBe("google-client");
    expect(authorization.searchParams.get("access_type")).toBe("offline");
    expect(authorization.searchParams.get("prompt")).toBe("consent");
    expect(authorization.searchParams.get("scope")).toContain("youtube.readonly");
    expect(authorization.searchParams.has("disable_auto_auth")).toBe(false);

    const youtube: YoutubeClientImpl = new YoutubeClientImpl(
      { token: "" },
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({})),
      { linked: () => oauth.linked("youtube"), token: (rejected) => oauth.token("youtube", rejected) },
    );
    expect(await youtube.ready()).toBe(false);
    await oauth.connect("youtube", "code", "state-1");
    expect((fetcher.mock.calls[0]?.[1]?.body as URLSearchParams).get("client_id")).toBe("google-client");
    expect(fetcher.mock.calls[1]?.[0]).toContain("/youtube/v3/channels?part=snippet&mine=true");
    const [status]: SocialConnection[] = (await oauth.status(origin)).filter((c) => c.provider === "youtube");
    expect(status?.account).toEqual({ id: "UC123", name: "My Channel" });
    expect(youtube.configured).toBe(false);
    expect(await youtube.ready()).toBe(true);

    expect(await oauth.token("youtube")).toEqual({
      token: "g-access-2",
      expiresAt: expect.any(Number),
      scope: "yt",
    });
    const refresh: URLSearchParams = fetcher.mock.calls[2]?.[1]?.body as URLSearchParams;
    expect(refresh.get("refresh_token")).toBe("g-refresh");
    // Still valid: no new refresh, and the kept refresh token still works later.
    expect((await oauth.token("youtube"))?.token).toBe("g-access-2");
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(await settingsRepo.get("connection.youtube")).not.toMatch(/g-(access|refresh)/);
  });

  it("links a Facebook Page and its Instagram account and saves them as the persona's Meta keys", async () => {
    const endpoint: string = `${origin}/api/connections/meta`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-meta-")));
    config.socialOAuth.meta = {
      clientId: "meta-app",
      clientSecret: "meta-secret",
      redirectUri: `${endpoint}/callback`,
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    const keys: Map<string, string> = new Map([["META_IG_USER_ID", "pasted-ig"]]);
    const pages: Response = Response.json({
      data: [
        { id: "p1", name: "No Instagram Page", access_token: "page-1-token" },
        {
          id: "p2",
          name: "Persona Page",
          access_token: "page-2-token",
          instagram_business_account: { id: "ig-2", username: "persona" },
        },
      ],
    });
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: "short-user" }))
      .mockResolvedValueOnce(Response.json({ access_token: "long-user", expires_in: 5_184_000 }))
      .mockResolvedValueOnce(pages.clone())
      .mockResolvedValueOnce(pages.clone())
      .mockResolvedValueOnce(pages);
    const oauth: SocialOAuth = socialOAuth(settingsRepo, config, fetcher, {
      personaKeys: {
        update: async (values) => {
          for (const [name, value] of Object.entries(values)) {
            if (value === null) keys.delete(name);
            else keys.set(name, value);
          }
        },
      },
    });

    const authorization: URL = new URL(await oauth.authorize("meta", "state-1"));
    expect(authorization.href).toMatch(/^https:\/\/www\.facebook\.com\/v\d+\.\d+\/dialog\/oauth\?/);
    expect(authorization.searchParams.get("client_id")).toBe("meta-app");
    expect(authorization.searchParams.get("scope")).toContain("instagram_content_publish");

    await oauth.connect("meta", "code", "state-1");
    const exchange: URL = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(exchange.pathname).toMatch(/\/oauth\/access_token$/);
    expect(exchange.searchParams.get("code")).toBe("code");
    expect(new URL(String(fetcher.mock.calls[1]?.[0])).searchParams.get("fb_exchange_token")).toBe("short-user");
    expect(fetcher.mock.calls[2]?.[1]?.headers).toEqual({ Authorization: "Bearer long-user" });
    // The Page with an Instagram account is picked first.
    expect(Object.fromEntries(keys)).toEqual({
      META_ACCESS_TOKEN: "page-2-token",
      META_PAGE_ID: "p2",
      META_IG_USER_ID: "ig-2",
    });
    const [meta]: SocialConnection[] = (await oauth.status(origin)).filter((c) => c.provider === "meta");
    expect(meta?.account).toEqual({ id: "p2", name: "Persona Page · @persona" });
    expect(meta?.choices?.map((page) => page.id)).toEqual(["p1", "p2"]);
    expect(await settingsRepo.get("connection.meta")).not.toMatch(/user|token/);

    await oauth.selectAccount("meta", "p1");
    expect(Object.fromEntries(keys)).toEqual({ META_ACCESS_TOKEN: "page-1-token", META_PAGE_ID: "p1" });
    await expect(oauth.selectAccount("meta", "elsewhere")).rejects.toThrow(/not shared/);

    await oauth.disconnect("meta");
    expect(keys.size).toBe(0);
    expect(await settingsRepo.get("connection.meta")).toBeNull();
  });

  it("derives every OAuth callback from APP_URL unless one is set explicitly", () => {
    const config: Config = configFrom({
      APP_URL: "https://persona.example/",
      META_REDIRECT_URI: "https://other.example/api/connections/meta/callback",
    });
    expect(config.socialOAuth.tiktok?.redirectUri).toBe("https://persona.example/api/connections/tiktok/callback");
    expect(config.socialOAuth.youtube?.redirectUri).toBe("https://persona.example/api/connections/youtube/callback");
    expect(config.socialOAuth.meta?.redirectUri).toBe("https://other.example/api/connections/meta/callback");
    expect(configFrom({}).socialOAuth.tiktok?.redirectUri).toBe("");
  });

  it("renews linked tokens before they expire and flags a grant the provider turned down", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-keepalive-")));
    config.socialOAuth.tiktok = {
      clientId: "client",
      clientSecret: "secret",
      redirectUri: `${origin}/api/connections/tiktok/callback`,
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    const log: Log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Log;
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ access_token: "a1", refresh_token: "r1", scope: "video.list", expires_in: 86_400 }),
      )
      .mockResolvedValueOnce(Response.json({ data: { user: { open_id: "id", display_name: "Name" } } }));
    const oauth: SocialOAuth = socialOAuth(settingsRepo, config, fetcher);
    await oauth.connect("tiktok", "code", "state-1");

    // A day-long token is not due yet.
    await oauth.keepAlive(log);
    expect(fetcher).toHaveBeenCalledTimes(2);

    // With under 2 hours left it is renewed, and the rotated refresh token is saved.
    vi.useFakeTimers({ now: Date.now() + 23 * 3_600_000, toFake: ["Date"] });
    fetcher.mockResolvedValueOnce(Response.json({ access_token: "a2", refresh_token: "r2", expires_in: 86_400 }));
    await oauth.keepAlive(log);
    expect((fetcher.mock.calls[2]?.[1]?.body as URLSearchParams).get("refresh_token")).toBe("r1");
    expect(await linkedTiktok(oauth).videoAccess()).toBe("a2");

    // A day later the provider turns the grant down: the connection is flagged and not retried every hour.
    vi.setSystemTime(Date.now() + 23 * 3_600_000);
    fetcher.mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }));
    await oauth.keepAlive(log);
    const [status]: SocialConnection[] = await oauth.status(origin);
    expect(status?.error).toMatch(/Reconnect TikTok/);
    // Server setup details are for the operator only.
    expect(status?.callbackUrl).toBeNull();
    expect((await oauth.status(origin, true))[0]?.callbackUrl).toBe(`${origin}/api/connections/tiktok/callback`);
    await oauth.keepAlive(log);
    expect(fetcher).toHaveBeenCalledTimes(4);

    vi.useRealTimers();
  });

  it("asks for a reconnect only when the provider rejects the grant itself", () => {
    expect(isGrantRejection(400, { error: "invalid_grant" })).toBe(true);
    expect(isGrantRejection(401, {})).toBe(true);
    expect(isGrantRejection(400, { error: { code: 190, message: "Session expired" } })).toBe(true);
    expect(isGrantRejection(400, { error: { code: 4, message: "Application request limit reached" } })).toBe(false);
    expect(isGrantRejection(429, { error: "rate_limited" })).toBe(false);
    expect(isGrantRejection(503, { error: "invalid_grant" })).toBe(false);
    expect(isGrantRejection(400, { error: "invalid_request" })).toBe(false);
  });

  it("still reads grants saved before multi-tenancy (v1) and binds new ones to the persona (v2)", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-v1-")));
    config.socialOAuth.tiktok = {
      clientId: "client",
      clientSecret: "secret",
      redirectUri: `${origin}/api/connections/tiktok/callback`,
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database, "owner");
    // A v1 grant exactly as the single-user app wrote it: AES-GCM, key from APP_SECRET, data "provider:clientId".
    const key: CryptoKey = await crypto.subtle.importKey(
      "raw",
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode("social-oauth:" + config.appSecret)),
      "AES-GCM",
      false,
      ["encrypt"],
    );
    const iv: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(12));
    const grant: string = JSON.stringify({
      accessToken: "old-access",
      refreshToken: "old-refresh",
      scope: "video.list",
      expiresAt: Date.now() + 86_400_000,
    });
    const sealed: ArrayBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("tiktok:client") },
      key,
      new TextEncoder().encode(grant),
    );
    const b64u: (bytes: Uint8Array) => string = (bytes) => Buffer.from(bytes).toString("base64url");
    await settingsRepo.set(
      "connection.tiktok",
      JSON.stringify({ account: null, clientId: "client", grant: `v1.${b64u(iv)}.${b64u(new Uint8Array(sealed))}` }),
    );
    const owner: SocialOAuth = socialOAuth(settingsRepo, config, vi.fn<typeof fetch>());
    expect(await linkedTiktok(owner).videoAccess()).toBe("old-access");
    // The same row under another persona's name no longer decrypts once rewritten as v2.
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 86_400 }),
      )
      .mockResolvedValueOnce(Response.json({ data: { user: { open_id: "id", display_name: "Name" } } }));
    const refreshing: SocialOAuth = socialOAuth(settingsRepo, config, fetcher);
    expect((await refreshing.token("tiktok", "old-access"))?.token).toBe("new-access");
    expect(await settingsRepo.get("connection.tiktok")).toContain('"grant":"v2.');
    const other: SocialOAuth = socialOAuth(settingsRepo, config, vi.fn<typeof fetch>(), {
      personaId: "t_someone_else_123456",
    });
    await expect(linkedTiktok(other).videoAccess()).rejects.toThrow();
  });
  it("uses TikTok's Desktop PKCE for a loopback callback and refuses plain-HTTP hosts that are not loopback", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-pkce-")));
    const callback: string = "http://localhost:8787/api/connections/tiktok/callback";
    config.socialOAuth.tiktok = { clientId: "client", clientSecret: "secret", redirectUri: callback };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ access_token: "a", refresh_token: "r", scope: "user.info.basic,video.list", expires_in: 3600 }),
      )
      .mockResolvedValueOnce(Response.json({ data: { user: { open_id: "id", display_name: "Local" } } }));
    const oauth: SocialOAuth = socialOAuth(new SettingsRepoImpl(runtime.database, "owner"), config, fetcher);
    expect(oauth.callback("tiktok")?.href).toBe(callback);
    const authorization: URL = new URL(await oauth.authorize("tiktok", "state-1"));
    expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
    const challenge: string = authorization.searchParams.get("code_challenge") ?? "";
    expect(challenge).toMatch(/^[0-9a-f]{64}$/);
    await oauth.connect("tiktok", "code", "state-1");
    const verifier: string = (fetcher.mock.calls[0]?.[1]?.body as URLSearchParams).get("code_verifier") ?? "";
    expect(createHash("sha256").update(verifier).digest("hex")).toBe(challenge);
    // An HTTPS callback is a web app: no PKCE.
    config.socialOAuth.tiktok = {
      clientId: "client",
      clientSecret: "secret",
      redirectUri: "https://persona.example/api/connections/tiktok/callback",
    };
    expect(new URL(await oauth.authorize("tiktok", "s")).searchParams.has("code_challenge")).toBe(false);
    for (const host of ["localhost.example:8787", "192.168.1.10:8787", "0.0.0.0:8787"]) {
      config.socialOAuth.tiktok = {
        clientId: "client",
        clientSecret: "secret",
        redirectUri: `http://${host}/api/connections/tiktok/callback`,
      };
      expect(oauth.callback("tiktok")).toBeNull();
    }
  });
});
