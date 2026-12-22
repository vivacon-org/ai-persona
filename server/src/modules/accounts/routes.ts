import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString, expectString } from "@/modules/shared/infra/http/request-validators";
import type { AccountService } from "./domain/service/account-service";
import type { PersonasService } from "./domain/service/personas-service";
import type { LoginResult } from "./domain/valueobject/login-result";
import type { SessionInfo } from "./domain/valueobject/session-info";
import { SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/session-settings";

export type AccountRoutesDeps = {
  accountService: AccountService;
  personasService: PersonasService;
  /** Public address of the app for links in emails (APP_URL); the request's own origin when not set. */
  appUrl: string | null;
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
    onSignup,
    onNewPersona,
    pendingPosts,
    onPersonaDeleted,
  }: AccountRoutesDeps,
): void {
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
      const result: LoginResult = await accountService.register({ ...payload, userAgent: userAgent(ctx) });
      await onSignup?.(result.personaId);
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
      const session: SessionInfo = await requireSession(ctx);
      const payload: { current: string; next: string } = ctx.req.valid("json");
      await accountService.changePassword(session, payload.current, payload.next);
      return ctx.json({ ok: true });
    },
  );

  const personaName = jsonBody((data) => ({ name: expectString(data, "name") }));
  // Makes a persona and opens it.
  app.post("/api/personas", personaName, async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    const id: string = await personasService.create(session.userId, session.personaId, ctx.req.valid("json").name);
    await onNewPersona?.(id, session.personaId);
    startSession(ctx, await accountService.openPersona(session, id, userAgent(ctx)));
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
    startSession(ctx, await accountService.openPersona(session, id, userAgent(ctx)));
    return ctx.json({ ok: true, personaId: id });
  });
}
