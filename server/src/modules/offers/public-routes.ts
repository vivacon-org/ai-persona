import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { PublicLinkPageService } from "./domain/service/public-link-page-service";
import type { PublicLinkPage } from "./domain/valueobject/public-link-page";
import { LINK_PAGE_CSS, LINK_PAGE_JS } from "./page/link-page-assets";
import { linkPageHtml, missingLinkPageHtml } from "./page/link-page-html";

export type PublicLinkRoutesDeps = {
  publicLinkPageService: PublicLinkPageService;
  /** Counts a call of this visitor; false when the network sent too many. */
  mayCount(context: Context): Promise<boolean>;
  /** Our own users looking at their page are not its audience. */
  sessionCookie: string;
};

const ASSET_CACHE = "public, max-age=3600";

/** The page behind the link in a persona's profile. No login; it shows published pages only. */
export function publicLinkRoutes(app: Hono, deps: PublicLinkRoutesDeps): void {
  const { publicLinkPageService } = deps;
  app.get("/p/assets/page.css", (ctx) =>
    ctx.body(LINK_PAGE_CSS, 200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": ASSET_CACHE }),
  );
  app.get("/p/assets/page.js", (ctx) =>
    ctx.body(LINK_PAGE_JS, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": ASSET_CACHE }),
  );
  app.get("/p/:handle", async (ctx) => {
    const language: string | undefined = ctx.req.header("accept-language");
    ctx.header("Vary", "Accept-Language");
    ctx.header("Cache-Control", "no-cache");
    const page: PublicLinkPage | null = await publicLinkPageService.find(ctx.req.param("handle"));
    return page ? ctx.html(linkPageHtml(page, language)) : ctx.html(missingLinkPageHtml(language), 404);
  });
  app.post("/api/links/:handle/count", async (ctx) => {
    if (!getCookie(ctx, deps.sessionCookie) && (await deps.mayCount(ctx)))
      await publicLinkPageService.count(ctx.req.param("handle"), ctx.req.query("offer") || null);
    return ctx.body(null, 204);
  });
}
