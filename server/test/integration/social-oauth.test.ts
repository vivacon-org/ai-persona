import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { makeApp } from "../../src/app/app";
import { buildContainer, type Container } from "../../src/app/build";
import { localRuntime } from "../../src/app/container";
import type { Runtime } from "../../src/app/runtime";
import {
  SocialOAuth,
  type SocialConnection,
  type SocialProvider,
} from "../../src/modules/settings/infra/client/social-oauth";
import { SettingsRepoImpl } from "../../src/modules/settings/infra/persistence/settings-repo-impl";
import type { Config } from "../../src/modules/shared/domain/valueobject/config";
import { readJson, testConfig } from "../support/helpers";

describe("social account linking", () => {
  const origin: string = "https://persona.example";
  const providers: SocialProvider[] = ["youtube", "tiktok"];
  it.each(providers)("links %s only from the initiating session and stores encrypted credentials", async (provider) => {
    const prefix: string = `${origin}/api/connections`;
    const endpoint: string = `${prefix}/${provider}`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-oauth-")));
    config.socialOAuth[provider] = {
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
      .mockResolvedValueOnce(Response.json({ access_token: "provider-access", refresh_token: "provider-refresh" }))
      .mockResolvedValueOnce(
        Response.json(
          provider === "youtube"
            ? { items: [{ id: "account-id", snippet: { title: "Test Channel" } }] }
            : { data: { user: { open_id: "account-id", display_name: "Test Channel" } } },
        ),
      );
    container.socialOAuthService = new SocialOAuth(settingsRepo, config, fetcher);
    await container.authService.setAccount("owner@example.com", "correct horse");
    const app: Hono = makeApp(container);
    const session: string = "aip_session=" + (await container.authService.login("owner@example.com", "correct horse"));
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
    expect(authorization.searchParams.get("scope")).toBe(
      provider === "youtube" ? "https://www.googleapis.com/auth/youtube" : "user.info.basic",
    );
    expect(authorization.hostname).toBe(provider === "youtube" ? "accounts.google.com" : "www.tiktok.com");
    const stateCookie: string = started.headers.get("set-cookie")?.split(";")[0] ?? "";
    const headers: Record<string, string> = { cookie: `${session}; ${stateCookie}` };
    const wrongState: Response = await app.request(`${endpoint}/callback?code=test&state=wrong`, { headers });
    expect(wrongState.headers.get("location")).toBe("/?connection=expired#setup");
    expect(fetcher).not.toHaveBeenCalled();
    const linked: Response = await app.request(`${endpoint}/callback?code=test&state=${state}`, { headers });
    expect(linked.headers.get("location")).toBe("/?connection=linked#setup");
    const form: URLSearchParams = fetcher.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(form.get(provider === "youtube" ? "client_id" : "client_key")).toBe("client");
    expect(form.get("code")).toBe("test");
    expect(!!form.get("code_verifier")).toBe(provider === "youtube");
    expect(fetcher.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: "Bearer provider-access" });
    const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
    expect(stored).toContain('"grant":"v1.');
    expect(stored).not.toMatch(/provider-(access|refresh)/);
    const status: SocialConnection[] = await readJson(await app.request(prefix, { headers }));
    expect(status.find((connection) => connection.provider === provider)).toEqual({
      provider,
      callbackUrl: `${endpoint}/callback`,
      configured: true,
      tokenConfigured: false,
      canRemove: true,
      account: { id: "account-id", name: "Test Channel" },
    });
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(200);
    expect(await settingsRepo.get(`connection.${provider}`)).toBeNull();
  });

  it.each(providers)("verifies a %s refresh token without a callback URL", async (provider) => {
    const prefix: string = `${origin}/api/connections`;
    const endpoint: string = `${prefix}/${provider}`;
    const config: Config = testConfig(mkdtempSync(join(tmpdir(), "aip-token-")));
    config.socialOAuth[provider] = {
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
          ...(provider === "tiktok" ? { refresh_token: "rotated-refresh" } : {}),
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          access_token: "provider-access-2",
          ...(provider === "tiktok" ? { refresh_token: "latest-refresh" } : {}),
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          provider === "youtube"
            ? { items: [{ id: "account-id", snippet: { title: "Test Channel" } }] }
            : { data: { user: { open_id: "account-id", display_name: "Test Channel" } } },
        ),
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
    expect(retryForm.get("refresh_token")).toBe(provider === "tiktok" ? "rotated-refresh" : "bootstrap");
    expect(retryForm.has("redirect_uri")).toBe(false);
    const status: SocialConnection[] = await readJson(await app.request(prefix, { headers }));
    expect(status.find((connection) => connection.provider === provider)).toMatchObject({
      tokenConfigured: true,
      configured: false,
      canRemove: false,
      account: { id: "account-id", name: "Test Channel" },
    });
    const stored: string = (await settingsRepo.get(`connection.${provider}`)) ?? "";
    expect(stored).not.toMatch(/bootstrap|provider-access|rotated-refresh|latest-refresh/);
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(409);
    config.socialOAuth[provider].refreshToken = "";
    expect((await app.request(endpoint, { method: "DELETE", headers })).status).toBe(200);
    expect(await settingsRepo.get(`connection.${provider}`)).toBeNull();
  });
});
