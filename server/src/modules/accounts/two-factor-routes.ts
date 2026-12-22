import type { Context, Hono } from "hono";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectString } from "@/modules/shared/infra/http/request-validators";
import type { AccountService } from "./domain/service/account-service";
import type { SessionInfo } from "./domain/valueobject/session-info";

/** Two-factor login of the logged-in user. Every change asks for the password again. */
export function twoFactorRoutes(
  app: Hono,
  accountService: AccountService,
  requireSession: (ctx: Context) => Promise<SessionInfo>,
): void {
  app.get("/api/auth/two-factor", async (ctx) =>
    ctx.json(await accountService.twoFactorStatus(await requireSession(ctx))),
  );
  app.post(
    "/api/auth/two-factor/setup",
    jsonBody((data) => ({ password: expectString(data, "password") })),
    async (ctx) =>
      ctx.json(await accountService.beginTwoFactor(await requireSession(ctx), ctx.req.valid("json").password)),
  );
  app.post(
    "/api/auth/two-factor/enable",
    jsonBody((data) => ({ code: expectString(data, "code", 40) })),
    async (ctx) =>
      ctx.json({
        recoveryCodes: await accountService.enableTwoFactor(await requireSession(ctx), ctx.req.valid("json").code),
      }),
  );
  const passwordAndCode = jsonBody((data) => ({
    password: expectString(data, "password"),
    code: expectString(data, "code", 40),
  }));
  app.post("/api/auth/two-factor/disable", passwordAndCode, async (ctx) => {
    const { password, code } = ctx.req.valid("json");
    await accountService.disableTwoFactor(await requireSession(ctx), password, code);
    return ctx.json({ ok: true });
  });
  app.post("/api/auth/two-factor/recovery-codes", passwordAndCode, async (ctx) => {
    const { password, code } = ctx.req.valid("json");
    return ctx.json({
      recoveryCodes: await accountService.renewRecoveryCodes(await requireSession(ctx), password, code),
    });
  });
}
