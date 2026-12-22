import { mkdtempSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { buildContainer, type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { SocialOAuth, type SocialConnection, type SocialProvider } from "@/modules/settings/infra/client/social-oauth";
import { TiktokClientImpl } from "@/modules/shared/infra/client/tiktok-client-impl";
import { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { readJson, testConfig } from "../support/helpers";

describe("social account linking", () => {
  const origin: string = "https://persona.example";
  const provider: SocialProvider = "tiktok";
  it.each([origin, "http://localhost:8787", "http://127.0.0.1:8787"])(
    "links TikTok from the initiating session at %s without a preconfigured refresh token",
    async (origin) => {
      const prefix: string = `${origin}/api/connections`;
      const endpoint: string = `${prefix}/${provider}`;
      const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-oauth-")));
      config.socialOAuth[provider] = {
        accessToken: "",
        clientId: "client",
        clientSecret: "secret",
        redirectUri: `${endpoint}/callback`,
        refreshToken: "",
      };
      const runtime: Runtime = await localRuntime(config, ":memory:");
      const container: Container = buildContainer(config, runtime);
      const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database);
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
      container.socialOAuthService = new SocialOAuth(settingsRepo, config, fetcher);
      await container.authService.setAccount("owner@example.com", "correct horse");
      const app: Hono = makeApp(container);
      const session: string =
        "aip_session=" + (await container.authService.login("owner@example.com", "correct horse"));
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
      expect(form.get("redirect_uri")).toBe(`${endpoint}/callback`);
      expect(authorization.searchParams.has("code_verifier")).toBe(false);
      if (origin.startsWith("http:")) {
        const verifier: string = form.get("code_verifier") ?? "";
        expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
        expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
        expect(authorization.searchParams.get("code_challenge")).toBe(
          createHash("sha256").update(verifier).digest("hex"),
        );
      } else {
        expect(form.has("code_verifier")).toBe(false);
        expect(authorization.searchParams.has("code_challenge")).toBe(false);
      }
      expect(fetcher.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: "Bearer provider-access" });
      const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
      expect(await container.socialOAuthService.canReadVideos()).toBe(true);
      expect(await container.socialOAuthService.videoAccess()).toBe("provider-access");
      expect(stored).toContain('"grant":"v1.');
      expect(stored).not.toMatch(/provider-(access|refresh)/);
      const status: SocialConnection[] = await readJson(await app.request(prefix, { headers }));
      expect(status).toEqual([
        {
          provider,
          callbackUrl: `${endpoint}/callback`,
          configured: true,
          tokenConfigured: false,
          canRemove: true,
          account: { id: "account-id", name: "Test Account" },
        },
      ]);
      expect((await app.request(`${prefix}/youtube/start`, { method: "POST", headers })).status).toBe(404);
      expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(200);
      expect(await settingsRepo.get(`connection.${provider}`)).toBeNull();
    },
  );

  it("rejects HTTP redirects outside explicit loopback ports", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-oauth-")));
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const oauth: SocialOAuth = new SocialOAuth(new SettingsRepoImpl(runtime.database), config);
    for (const host of ["localhost", "localhost.example:8787", "192.168.1.10:8787", "0.0.0.0:8787"]) {
      config.socialOAuth.tiktok.redirectUri = `http://${host}/api/connections/tiktok/callback`;
      expect(oauth.callback(provider)).toBeNull();
    }
  });

  it("verifies a TikTok refresh token without a callback URL", async () => {
    const prefix: string = `${origin}/api/connections`;
    const endpoint: string = `${prefix}/${provider}`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-token-")));
    config.socialOAuth[provider] = {
      accessToken: "",
      clientId: "client",
      clientSecret: "secret",
      redirectUri: "",
      refreshToken: "bootstrap",
    };
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database);
    const container: Container = buildContainer(config, runtime);
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "provider-access",
          refresh_token: "rotated-refresh",
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          access_token: "provider-access-2",
          refresh_token: "latest-refresh",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { user: { open_id: "account-id", display_name: "Test Account" } } }),
      );
    container.socialOAuthService = new SocialOAuth(settingsRepo, config, fetcher);
    await container.authService.setAccount("owner@example.com", "correct horse");
    const app: Hono = makeApp(container);
    const session: string = "aip_session=" + (await container.authService.login("owner@example.com", "correct horse"));
    const headers: Record<string, string> = { cookie: session, origin };
    const verify: () => Promise<Response> = async () =>
      app.request(`${endpoint}/verify-token`, { method: "POST", headers });
    expect((await app.request(`${endpoint}/verify-token`, { method: "POST" })).status).toBe(401);
    const lockKey: string = `lock.connection.${provider}`;
    const lock: string = (await settingsRepo.claim(lockKey, 60_000)) ?? "";
    expect(lock).toBeTruthy();
    expect((await verify()).status).toBe(409);
    expect(fetcher).not.toHaveBeenCalled();
    await settingsRepo.release(lockKey, lock);
    expect((await verify()).status).toBe(502);
    expect((await verify()).status).toBe(200);
    const firstForm: URLSearchParams = fetcher.mock.calls[0]?.[1]?.body as URLSearchParams;
    const retryForm: URLSearchParams = fetcher.mock.calls[2]?.[1]?.body as URLSearchParams;
    expect(firstForm.get("grant_type")).toBe("refresh_token");
    expect(firstForm.get("refresh_token")).toBe("bootstrap");
    expect(retryForm.get("refresh_token")).toBe("rotated-refresh");
    expect(retryForm.has("redirect_uri")).toBe(false);
    const status: SocialConnection[] = await readJson(await app.request(prefix, { headers }));
    expect(status.find((connection) => connection.provider === provider)).toMatchObject({
      tokenConfigured: true,
      configured: false,
      canRemove: false,
      account: { id: "account-id", name: "Test Account" },
    });
    const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
    expect(stored).not.toMatch(/bootstrap|provider-access|rotated-refresh|latest-refresh/);
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(409);
    config.socialOAuth[provider].refreshToken = "";
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(200);
    expect(await settingsRepo.get(`connection.${provider}`)).toBeNull();
  });

  it("supports a direct TikTok access token through TiktokClientImpl", async () => {
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-tiktok-direct-")));
    config.socialOAuth.tiktok.accessToken = "direct-tiktok-token";
    const runtime: Runtime = await localRuntime(config, ":memory:");
    const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(runtime.database);
    const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ error: { code: "ok" }, data: { user: { open_id: "account-id", display_name: "Creator" } } }),
      )
      .mockResolvedValueOnce(new Response("private body", { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: { code: "access_token_invalid", message: "secret" } }));
    const oauth: SocialOAuth = new SocialOAuth(settingsRepo, config, fetcher);
    const client: TiktokClientImpl = new TiktokClientImpl(oauth, fetcher);
    expect(await client.configured()).toBe(true);
    expect(await oauth.videoAccess()).toBe("direct-tiktok-token");
    expect(await client.check()).toBe("Token works: TikTok Creator");
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name");
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer direct-tiktok-token" });
    await expect(client.check()).rejects.toThrow(
      /^TikTok access token is invalid or expired\. Replace TIKTOK_ACCESS_TOKEN\.$/,
    );
    await expect(client.check()).rejects.toThrow(
      /^TikTok access token is invalid or expired\. Replace TIKTOK_ACCESS_TOKEN\.$/,
    );
  });
});
