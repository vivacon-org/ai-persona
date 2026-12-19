import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Log } from "../shared/domain/port/logger";
import { DomainError } from "../shared/domain/valueobject/domain-error";
import { b64u, randomBytes, Signer } from "../shared/infra/config/secrets";
import { SESSION_COOKIE } from "./domain/valueobject/auth-error";
import { type SocialOAuth, type SocialProvider, socialCallbackPath } from "./infra/client/social-oauth";

type SocialRoutesDeps = { socialOAuthService: SocialOAuth; config: { appSecret: string }; log: Log };
const base: string = "/api/connections";
const stateLifetime: number = 600;

export function socialRoutes(app: Hono, { socialOAuthService, config, log }: SocialRoutesDeps): void {
  const signer: Signer = new Signer(config.appSecret);
  const providers: SocialProvider[] = ["youtube", "tiktok"];
  app.use(base, async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });
  app.use(`${base}/*`, async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    ctx.header("Referrer-Policy", "no-referrer");
    await next();
  });
  app.get(base, async (ctx) => ctx.json(await socialOAuthService.status(new URL(ctx.req.url).origin)));

  for (const provider of providers) {
    const path: string = socialCallbackPath(provider);
    const name: string = `aip_oauth_${provider}`;
    app.post(`${base}/${provider}/verify-token`, async (ctx) => {
      if (ctx.req.header("origin") !== new URL(ctx.req.url).origin)
        return ctx.json({ error: "Open Settings to verify the token." }, 403);
      try {
        await socialOAuthService.verifyToken(provider);
        return ctx.json({ ok: true });
      } catch (error) {
        if (error instanceof DomainError) throw error;
        log.warn(`Could not verify the configured ${provider} refresh token.`);
        return ctx.json({ error: "Token verification failed. Check the provider credentials and refresh token." }, 502);
      }
    });
    app.post(`${base}/${provider}/start`, async (ctx) => {
      const callback: URL | null = socialOAuthService.callback(provider);
      if (!callback || !socialOAuthService.configured(provider))
        return ctx.json({ error: "Configure this provider on the server first." }, 503);
      if (ctx.req.header("origin") !== callback.origin)
        return ctx.json({ error: "Open the app at the configured callback origin." }, 403);
      const session: string = getCookie(ctx, SESSION_COOKIE) ?? "";
      const state: string = b64u(randomBytes(32));
      const expires: number = Date.now() + stateLifetime * 1000;
      const binding: string = JSON.stringify([provider, callback.href, session, state, expires]);
      const verifier: string = await signer.sign(`oauth-pkce:${binding}`);
      const challenge: string = b64u(
        new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
      );
      setCookie(ctx, name, `${state}.${expires}.${await signer.sign(`oauth-state:${binding}`)}`, {
        path,
        secure: callback.protocol === "https:",
        httpOnly: true,
        sameSite: "Lax",
        maxAge: stateLifetime,
      });
      return ctx.json({ url: socialOAuthService.authorize(provider, state, challenge) });
    });
    app.get(path, async (ctx) => {
      const result: (outcome: string) => Response = (outcome) => ctx.redirect(`/?connection=${outcome}#setup`);
      const callback: URL | null = socialOAuthService.callback(provider);
      const session: string = getCookie(ctx, SESSION_COOKIE) ?? "";
      const [state, expiry, signature]: string[] = (getCookie(ctx, name) ?? "").split(".");
      const expires: number = Number(expiry);
      const binding: string = JSON.stringify([provider, callback?.href, session, state, expires]);
      if (
        !callback ||
        !socialOAuthService.configured(provider) ||
        !state ||
        state !== ctx.req.query("state") ||
        !Number.isFinite(expires) ||
        expires <= Date.now() ||
        !signature ||
        !(await signer.verify(`oauth-state:${binding}`, signature))
      )
        return result("expired");

      deleteCookie(ctx, name, { path, secure: callback.protocol === "https:", httpOnly: true, sameSite: "Lax" });
      const code: string | undefined = ctx.req.query("code");
      if (ctx.req.query("error") || !code) return result("denied");
      try {
        const linked: boolean = await socialOAuthService.connect(
          provider,
          code,
          await signer.sign(`oauth-pkce:${binding}`),
        );
        return result(linked ? "linked" : "no-channel");
      } catch {
        log.warn(`Could not connect ${provider} through OAuth.`);
        return result("failed");
      }
    });
    app.delete(`${base}/${provider}`, async (ctx) => {
      await socialOAuthService.disconnect(provider);
      return ctx.json({ ok: true });
    });
  }
}
