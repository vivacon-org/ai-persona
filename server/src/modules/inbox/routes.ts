import type { Hono } from "hono";
import type { Log } from "@/modules/shared/domain/port/logger";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectEnum, expectString } from "@/modules/shared/infra/http/request-validators";
import type { InboxService } from "./domain/service/inbox-service";
import { INBOX_LIMITS } from "./domain/valueobject/inbox-limits";
import { INBOX_VIEWS, type InboxView } from "./domain/valueobject/inbox-status";

export type InboxRoutesDeps = {
  inboxService: InboxService;
  log: Log;
  /** Whether a provider pushes new comments to this persona (webhook), or they only arrive by sync. */
  inboxLive(): Promise<boolean>;
};

/** The Inbox tab: the list, Refresh, and what the user does with one comment. */
export function inboxRoutes(app: Hono, { inboxService, log, inboxLive }: InboxRoutesDeps): void {
  app.get("/api/inbox", async (ctx) => {
    const asked: string | undefined = ctx.req.query("view");
    const view: InboxView = INBOX_VIEWS.find((candidate) => candidate === asked) ?? "open";
    const [items, channels, live] = await Promise.all([inboxService.list(view), inboxService.channels(), inboxLive()]);
    return ctx.json({ items, channels, live, replyLimit: INBOX_LIMITS.reply });
  });
  app.post("/api/inbox/sync", async (ctx) => ctx.json(await inboxService.sync(log)));
  app.post("/api/inbox/:id/draft", async (ctx) => ctx.json(await inboxService.draft(ctx.req.param("id"))));
  app.post(
    "/api/inbox/:id/reply",
    jsonBody((data) => ({ text: expectString(data, "text", INBOX_LIMITS.reply) })),
    async (ctx) => ctx.json(await inboxService.reply(ctx.req.param("id"), ctx.req.valid("json").text)),
  );
  app.post("/api/inbox/:id/hide", async (ctx) => ctx.json(await inboxService.hide(ctx.req.param("id"))));
  app.put(
    "/api/inbox/:id",
    jsonBody((data) => ({ status: expectEnum(data, "status", ["open", "done"] as const) })),
    async (ctx) => ctx.json(await inboxService.setStatus(ctx.req.param("id"), ctx.req.valid("json").status)),
  );
}
