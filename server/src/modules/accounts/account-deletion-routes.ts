import type { Context, Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectOptionalString, expectString } from "@/modules/shared/infra/http/request-validators";
import type { PersonaInfo } from "./domain/valueobject/persona-info";
import type { SessionInfo } from "./domain/valueobject/session-info";
import { DEVICE_COOKIE, SESSION_COOKIE } from "./domain/valueobject/session-settings";
import type { AccountRoutesDeps } from "./routes";

/** A user deletes their own account with everything in it. */
export function accountDeletionRoutes(
  app: Hono,
  {
    accountService,
    personasService,
    pendingPosts,
    onPersonaDeleted,
  }: Pick<AccountRoutesDeps, "accountService" | "personasService" | "pendingPosts" | "onPersonaDeleted">,
  requireSession: (ctx: Context) => Promise<SessionInfo>,
): void {
  /** What would be lost, or throws why the account cannot be deleted now. */
  const checkDeletion = async (session: SessionInfo): Promise<{ personas: PersonaInfo[]; scheduledPosts: number }> => {
    accountService.requireAccountDeletable(session);
    const personas: PersonaInfo[] = await personasService.list(session.userId);
    const posts: { scheduled: number; publishing: number }[] = await Promise.all(
      personas.map(({ id }) => pendingPosts(id)),
    );
    if (posts.some(({ publishing }) => publishing > 0))
      throw new AuthError("A post is going out right now. Try again in a few minutes.", 409);
    return { personas, scheduledPosts: posts.reduce((sum, { scheduled }) => sum + scheduled, 0) };
  };
  app.get("/api/auth/account/deletion", async (ctx) => {
    const session: SessionInfo = await requireSession(ctx);
    const { personas, scheduledPosts } = await checkDeletion(session);
    const { enabled }: { enabled: boolean } = await accountService.twoFactorStatus(session);
    return ctx.json({ personas: personas.map(({ name }) => name), scheduledPosts, asksCode: enabled });
  });
  app.post(
    "/api/auth/account/delete",
    jsonBody((data) => ({ password: expectString(data, "password"), code: expectOptionalString(data, "code") })),
    async (ctx) => {
      const session: SessionInfo = await requireSession(ctx);
      const { personas } = await checkDeletion(session);
      const { password, code }: { password: string; code: string } = ctx.req.valid("json");
      await accountService.deleteAccount(session, password, code);
      for (const { id } of personas) await onPersonaDeleted(id);
      deleteCookie(ctx, SESSION_COOKIE, { path: "/" });
      deleteCookie(ctx, DEVICE_COOKIE, { path: "/api/auth" });
      return ctx.json({ ok: true });
    },
  );
}
