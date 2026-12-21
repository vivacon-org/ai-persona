import type { Context, Hono, TypedResponse } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthService } from "./domain/port/auth-service";
import { SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/auth-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString } from "@/modules/shared/infra/http/request-validators";

export type AuthRoutesDeps = {
  authService: AuthService;
};

/** Login, logout and the guard that protects /api and /media. Must be registered before the other routes. */
export function authRoutes(app: Hono, container: AuthRoutesDeps): void {
  // Login. Everything under /api and /media needs it, except these /api/auth routes.
  // There is no route to create an account: the one account is made with npm run account on the server.
  const login: (ctx: Context, cookie: string) => void = (ctx: Context, cookie: string) =>
    setCookie(ctx, SESSION_COOKIE, cookie, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
      secure: new URL(ctx.req.url).protocol === "https:",
    });
  app.get("/api/auth/status", async (ctx) =>
    ctx.json({
      needsSetup: await container.authService.needsSetup(),
      loggedIn: await container.authService.check(getCookie(ctx, SESSION_COOKIE)),
    }),
  );
  app.post(
    "/api/auth/login",
    jsonBody((data) => ({
      email: expectOptionalString(data, "email"),
      password: expectOptionalString(data, "password"),
    })),
    async (ctx) => {
      const payload: { email: string; password: string } = ctx.req.valid("json");
      login(ctx, await container.authService.login(payload.email, payload.password));
      return ctx.json({ ok: true });
    },
  );
  app.post("/api/auth/logout", async (ctx) => {
    await container.authService.logout(getCookie(ctx, SESSION_COOKIE));
    deleteCookie(ctx, SESSION_COOKIE, { path: "/" });
    return ctx.json({ ok: true });
  });
  const guard: (
    ctx: Context,
    next: () => Promise<void>,
  ) => Promise<void | (Response & TypedResponse<{ error: string }, 401, "json">)> = async (
    ctx: Context,
    next: () => Promise<void>,
  ) => {
    if (ctx.req.path.startsWith("/api/auth/")) return next();
    if (!(await container.authService.check(getCookie(ctx, SESSION_COOKIE))))
      return ctx.json({ error: "Please log in" }, 401);
    return next();
  };
  app.use("/api/*", guard);
  app.use("/media/*", guard);
}
