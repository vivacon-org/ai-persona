import type { Hono } from "hono";
import type { Container } from "../../app/build";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/auth-error";
import { body } from "../shared/infra/config/http";

/** Login, logout and the guard that protects /api and /media. Must be registered before the other routes. */
export function authRoutes(app: Hono, container: Container) {
  // Login. Everything under /api and /media needs it, except these /api/auth routes.
  // There is no route to create an account: the one account is made with npm run account on the server.
  const login = (ctx: Context, cookie: string) =>
    setCookie(ctx, SESSION_COOKIE, cookie, {
      httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400, secure: new URL(ctx.req.url).protocol === "https:",
    });
  app.get("/api/auth/status", async (ctx) =>
    ctx.json({ needsSetup: await container.auth.needsSetup(), loggedIn: await container.auth.check(getCookie(ctx, SESSION_COOKIE)) }));
  app.post("/api/auth/login", async (ctx) => {
    const payload = await body<{ email?: string; password?: string }>(ctx);
    login(ctx, await container.auth.login(String(payload.email ?? ""), String(payload.password ?? "")));
    return ctx.json({ ok: true });
  });
  app.post("/api/auth/logout", (ctx) => {
    deleteCookie(ctx, SESSION_COOKIE, { path: "/" });
    return ctx.json({ ok: true });
  });
  const guard = async (ctx: Context, next: () => Promise<void>) => {
    if (ctx.req.path.startsWith("/api/auth/")) return next();
    if (!(await container.auth.check(getCookie(ctx, SESSION_COOKIE)))) return ctx.json({ error: "Please log in" }, 401);
    return next();
  };
  app.use("/api/*", guard);
  app.use("/media/*", guard);
}
