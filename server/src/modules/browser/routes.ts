import type { Hono } from "hono";
import type { BrowserLinkService } from "./domain/service/browser-link-service";

/** Settings → Connections: a new key for the extension of the open persona. It is shown once. */
export function browserRoutes(app: Hono, { browserLinkService }: { browserLinkService: BrowserLinkService }): void {
  app.post("/api/browser/key", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    return ctx.json({ key: await browserLinkService.connect() });
  });
}
