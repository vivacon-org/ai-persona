import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString, expectString } from "@/modules/shared/infra/http/request-validators";
import type { AccountService } from "./domain/service/account-service";
import type { PersonasService } from "./domain/service/personas-service";
import type { LoginClient } from "./domain/valueobject/login-client";
import type { LoginOutcome } from "./domain/valueobject/login-outcome";
import type { LoginResult } from "./domain/valueobject/login-result";
import type { SessionInfo } from "./domain/valueobject/session-info";
import { DEVICE_COOKIE, DEVICE_DAYS, SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/session-settings";
import { accountDeletionRoutes } from "./account-deletion-routes";
import { twoFactorRoutes } from "./two-factor-routes";

/** Logins and sign-ups are a few short texts: far below an upload. */
const MAX_AUTH_BODY: number = 16 * 1024;

const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

export type AccountRoutesDeps = {
  accountService: AccountService;
  personasService: PersonasService;
  /** Public address of the app for links in emails (APP_URL); the request's own origin when not set. */
  appUrl: string | null;
  /** The address a request came from, for counting login attempts; null when it is not known. */
  clientIp: (ctx: Context) => string | null;
  /** Runs once for each new account (its persona), e.g. to give it starter data. */
  onSignup?: (personaId: string) => Promise<void>;
  /** Runs once for each further persona, with the persona it was made from. */
  onNewPersona?: (personaId: string, fromPersonaId: string) => Promise<void>;
  /** Posts of a persona that are waiting to go out, and that are going out right now. */
  pendingPosts: (personaId: string) => Promise<{ scheduled: number; publishing: number }>;
  /** Runs once a persona is deleted: deletes its data and files. */
  onPersonaDeleted: (personaId: string) => Promise<void>;
};

/** The session of a request, or null. */
export function sessionOf(ctx: Context, accountService: AccountService): Promise<SessionInfo | null> {
  return accountService.session(getCookie(ctx, SESSION_COOKIE));
}

/** Sign-up, login, logout and password reset (the only /api routes that work without a session), and the user's personas. */
export function accountRoutes(
  app: Hono,
  {
    accountService,
    personasService,
    appUrl,
    clientIp,
    onSignup,
    onNewPersona,
    pendingPosts,
    onPersonaDeleted,
  }: AccountRoutesDeps,
): void {
  // Behind a TLS proxy the request URL is http: APP_URL tells the public scheme.
  const secure = (ctx: Context): boolean =>
    new URL(ctx.req.url).protocol === "https:" || (appUrl ?? "").startsWith("https:");
  const rememberDevice = (ctx: Context, deviceToken: string): void =>
    setCookie(ctx, DEVICE_COOKIE, deviceToken, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/api/auth",
      maxAge: DEVICE_DAYS * 86_400,
      secure: secure(ctx),
    });
  const startSession = (ctx: Context, result: LoginResult): void =>
    setCookie(ctx, SESSION_COOKIE, result.token, {
      httpOnly: true,
      // Not Strict: the browser comes back from a provider's OAuth page with this cookie.
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
      secure: secure(ctx),
    });
  const clientOf = (ctx: Context): LoginClient => ({
    userAgent: ctx.req.header("user-agent") ?? null,
    ip: clientIp(ctx),
    deviceToken: getCookie(ctx, DEVICE_COOKIE),
  });
  app.use(
    "/api/auth/*",
    bodyLimit({ maxSize: MAX_AUTH_BODY, onError: (ctx) => ctx.json({ error: "Request body is too large" }, 413) }),
  );
  app.use("/api/auth/*", async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });

  const requireSession: (ctx: Context) => Promise<SessionInfo> = async (ctx: Context) => {
    const session: SessionInfo | null = await sessionOf(ctx, accountService);
    if (!session) throw new AuthError("Please log in", 401);
    return session;
  };

  app.get("/api/auth/status", async (ctx) => {
    const session: SessionInfo | null = await sessionOf(ctx, accountService);
    return ctx.json({
      loggedIn: Boolean(session),
      email: session?.email ?? null,
      signupOpen: accountService.signupOpen,
      personaId: session?.personaId ?? null,
      personas: session ? await personasService.list(session.userId) : [],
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
      const result: LoginResult = await accountService.register({ ...payload, client: clientOf(ctx) });
      await onSignup?.(result.personaId);
      startSession(ctx, result);
      rememberDevice(ctx, result.deviceToken);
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
      const { session, challenge }: LoginOutcome = await accountService.login(
        payload.email,
        payload.password,
        clientOf(ctx),
      );
      if (!session) return ctx.json({ ok: false, challenge });
      startSession(ctx, session);
      rememberDevice(ctx, session.deviceToken);
      return ctx.json({ ok: true, email: session.email });
    },
  );
  // The second step when two-factor login is on.
  app.post(
    "/api/auth/login/code",
    jsonBody((data) => ({ challenge: expectString(data, "challenge", 200), code: expectString(data, "code", 40) })),
    async (ctx) => {
      const payload: { challenge: string; code: string } = ctx.req.valid("json");
      const result: LoginResult = await accountService.completeLogin(payload.challenge, payload.code, clientOf(ctx));
      startSession(ctx, result);
      rememberDevice(ctx, result.deviceToken);
      return ctx.json({ ok: true, email: result.email });
    },
  );
  app.post("/api/auth/logout", async (ctx) => {
    await accountService.logout(getCookie(ctx, SESSION_COOKIE));
    deleteCookie(ctx, SESSION_COOKIE, { path: "/" });
    return ctx.json({ ok: true });
  });
  app.post("/api/auth/logout-others", async (ctx) => {
    await accountService.logoutOthers(await requireSession(ctx));
    return ctx.json({ ok: true });
  });
  // Always the same answer, so it never tells whether an email has an account.
  app.post(
    "/api/auth/forgot",
    jsonBody((data) => ({ email: expectString(data, "email") })),
    async (ctx) => {
      // The request's own origin comes from the Host header, which a client can set: only trusted for local use.
      const origin: URL = new URL(ctx.req.url);
      const base: string = (appUrl || origin.origin).replace(/\/$/, "");
      const local: boolean = [origin.href, base].every((address) => LOCAL_HOSTS.includes(new URL(address).hostname));
      if (!appUrl && !local)
        throw new DomainError("Password reset is not set up on this server (APP_URL).", "unavailable");
      // Said to everybody alike, so it does not tell whether the email has an account.
      if (!accountService.sendsEmail && !local)
        throw new DomainError(
          "This server cannot send emails. Ask whoever runs it to reset your password.",
          "unavailable",
        );
      await accountService.requestPasswordReset(
        ctx.req.valid("json").email,
        (token) => `${base}/#reset-password/${encodeURIComponent(token)}`,
        clientOf(ctx),
      );
      return ctx.json({ ok: true });
    },
  );
  app.post(
    "/api/auth/reset",
    jsonBody((data) => ({ token: expectString(data, "token"), password: expectString(data, "password") })),
    async (ctx) => {
      const payload: { token: string; password: string } = ctx.req.valid("json");
      const { deviceToken } = await accountService.resetPassword(payload.token, payload.password);
      rememberDevice(ctx, deviceToken);
      return ctx.json({ ok: true });
    },
  );
  app.post(
    "/api/auth/password",
    jsonBody((data) => ({ current: expectString(data, "current"), next: expectString(data, "next") })),
    async (ctx) => {
      const session: SessionInfo = await requireSession(ctx);
      const payload: { current: string; next: string } = ctx.req.valid("json");
      await accountService.changePassword(session, payload.current, payload.next);
      return ctx.json({ ok: true });
    },
  );

  twoFactorRoutes(app, accountService, requireSession);

  accountDeletionRoutes(app, { accountService, personasService, pendingPosts, onPersonaDeleted }, requireSession);

  const personaName = jsonBody((data) => ({ name: expectString(data, "name") }));
  // Makes a persona and opens it.
  app.post("/api/personas", personaName, async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    const id: string = await personasService.create(session.userId, session.personaId, ctx.req.valid("json").name);
    await onNewPersona?.(id, session.personaId);
    startSession(ctx, await accountService.openPersona(session, id, clientOf(ctx)));
    return ctx.json({ ok: true, personaId: id });
  });
  app.patch("/api/personas/:id", personaName, async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    await personasService.rename(session.userId, ctx.req.param("id"), ctx.req.valid("json").name);
    return ctx.json({ ok: true });
  });
  /** Whether the persona can be deleted now (throws why not), and how many scheduled posts would never go out. */
  const checkDeletion = async (session: SessionInfo, id: string): Promise<{ scheduledPosts: number }> => {
    await personasService.requireDeletable(session.userId, session.personaId, id);
    const { scheduled, publishing }: { scheduled: number; publishing: number } = await pendingPosts(id);
    if (publishing)
      throw new AuthError("A post of this persona is going out right now. Try again in a few minutes.", 409);
    return { scheduledPosts: scheduled };
  };
  app.get("/api/personas/:id/deletion", async (ctx) =>
    ctx.json(await checkDeletion(await requireSession(ctx), ctx.req.param("id"))),
  );
  app.delete("/api/personas/:id", async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    const id: string = ctx.req.param("id");
    await checkDeletion(session, id);
    await personasService.remove(session.userId, session.personaId, id);
    await onPersonaDeleted(id);
    return ctx.json({ ok: true });
  });
  app.post("/api/personas/:id/open", async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    const id: string = ctx.req.param("id");
    await personasService.requireOwn(session.userId, id);
    startSession(ctx, await accountService.openPersona(session, id, clientOf(ctx)));
    return ctx.json({ ok: true, personaId: id });
  });
}
