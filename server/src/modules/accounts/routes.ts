import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString, expectString } from "@/modules/shared/infra/http/request-validators";
import type { AccountService } from "./domain/service/account-service";
import type { LoginResult } from "./domain/valueobject/login-result";
import type { SessionInfo } from "./domain/valueobject/session-info";
import { SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/session-settings";

export type AccountRoutesDeps = {
  accountService: AccountService;
  /** Public address of the app for links in emails (APP_URL); the request's own origin when not set. */
  appUrl: string | null;
  /** Runs once for each new account (its tenant), e.g. to give it starter data. */
  onSignup?: (tenantId: string) => Promise<void>;
};

/** The session of a request, or null. */
export function sessionOf(ctx: Context, accountService: AccountService): Promise<SessionInfo | null> {
  return accountService.session(getCookie(ctx, SESSION_COOKIE));
}

/** Sign-up, login, logout and password reset: the only /api routes that work without a session. */
export function accountRoutes(app: Hono, { accountService, appUrl, onSignup }: AccountRoutesDeps): void {
  const startSession: (ctx: Context, result: LoginResult) => void = (ctx: Context, result: LoginResult) =>
    setCookie(ctx, SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
      // Behind a TLS proxy the request URL is http: APP_URL tells the public scheme.
      secure: new URL(ctx.req.url).protocol === "https:" || (appUrl ?? "").startsWith("https:"),
    });
  const userAgent: (ctx: Context) => string | null = (ctx: Context) => ctx.req.header("user-agent") ?? null;
  app.use("/api/auth/*", async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });

  app.get("/api/auth/status", async (ctx) => {
    const session: SessionInfo | null = await sessionOf(ctx, accountService);
    return ctx.json({
      loggedIn: Boolean(session),
      email: session?.email ?? null,
      signupOpen: accountService.signupOpen,
    });
  });
  app.post(
    "/api/auth/register",
    jsonBody((data) => ({
      email: expectString(data, "email"),
      password: expectString(data, "password"),
      name: expectOptionalString(data, "name"),
    })),
    async (ctx) => {
      const payload: { email: string; password: string; name: string } = ctx.req.valid("json");
      const result: LoginResult = await accountService.register({ ...payload, userAgent: userAgent(ctx) });
      await onSignup?.(result.tenantId);
      startSession(ctx, result);
      return ctx.json({ ok: true, email: result.email });
    },
  );
  app.post(
    "/api/auth/login",
    jsonBody((data) => ({
      email: expectOptionalString(data, "email"),
      password: expectOptionalString(data, "password"),
    })),
    async (ctx) => {
      const payload: { email: string; password: string } = ctx.req.valid("json");
      const result: LoginResult = await accountService.login(payload.email, payload.password, userAgent(ctx));
      startSession(ctx, result);
      return ctx.json({ ok: true, email: result.email });
    },
  );
  app.post("/api/auth/logout", async (ctx) => {
    await accountService.logout(getCookie(ctx, SESSION_COOKIE));
    deleteCookie(ctx, SESSION_COOKIE, { path: "/" });
    return ctx.json({ ok: true });
  });
  // Always the same answer, so it never tells whether an email has an account.
  app.post(
    "/api/auth/forgot",
    jsonBody((data) => ({ email: expectString(data, "email") })),
    async (ctx) => {
      // The request's own origin comes from the Host header, which a client can set: only trusted for local use.
      const origin: URL = new URL(ctx.req.url);
      const local: boolean = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
      if (!appUrl && !local)
        throw new DomainError("Password reset is not set up on this server (APP_URL).", "unavailable");
      const base: string = (appUrl || origin.origin).replace(/\/$/, "");
      await accountService.requestPasswordReset(
        ctx.req.valid("json").email,
        (token) => `${base}/#reset-password/${encodeURIComponent(token)}`,
      );
      return ctx.json({ ok: true });
    },
  );
  app.post(
    "/api/auth/reset",
    jsonBody((data) => ({ token: expectString(data, "token"), password: expectString(data, "password") })),
    async (ctx) => {
      const payload: { token: string; password: string } = ctx.req.valid("json");
      await accountService.resetPassword(payload.token, payload.password);
      return ctx.json({ ok: true });
    },
  );
  app.post(
    "/api/auth/password",
    jsonBody((data) => ({ current: expectString(data, "current"), next: expectString(data, "next") })),
    async (ctx) => {
      const session: SessionInfo | null = await sessionOf(ctx, accountService);
      if (!session) throw new AuthError("Please log in", 401);
      const payload: { current: string; next: string } = ctx.req.valid("json");
      await accountService.changePassword(session, payload.current, payload.next);
      return ctx.json({ ok: true });
    },
  );
}
