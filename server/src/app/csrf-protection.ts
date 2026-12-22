import type { Context, MiddlewareHandler } from "hono";

const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);
/** Called by providers' servers and proven by their signature; no cookie is read there. */
const SIGNED_PATH = "/api/webhooks/";

/**
 * Refuses changes that another website makes a logged-in browser send, whatever the content type. Browsers say where a
 * request comes from: Sec-Fetch-Site, or Origin in older ones, and a page cannot change either. A request with neither
 * is not from a browser (a script, a server), so it carries no cookie of a victim.
 */
export function csrfProtection(appUrl: string | null): MiddlewareHandler {
  const appHost: string | null = appUrl ? hostOf(appUrl) : null;
  return async (ctx, next) => {
    if (SAFE_METHODS.has(ctx.req.method) || ctx.req.path.startsWith(SIGNED_PATH) || sameSite(ctx, appHost))
      return next();
    return ctx.json({ error: "This request came from another website." }, 403);
  };
}

function sameSite(ctx: Context, appHost: string | null): boolean {
  const site: string | undefined = ctx.req.header("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin: string | undefined = ctx.req.header("origin");
  if (!origin) return true;
  // Hosts, not whole origins: behind a TLS proxy the server itself sees http.
  const host: string | null = hostOf(origin);
  return host !== null && (host === (ctx.req.header("host") ?? hostOf(ctx.req.url)) || host === appHost);
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null; // "null": a sandboxed page or a file
  }
}
