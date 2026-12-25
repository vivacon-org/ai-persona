import type { Context, MiddlewareHandler } from "hono";
import { BROWSER_WORKER_PATH } from "@/modules/browser";

const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);
/** Called by providers' servers (proven by a signature) and by the user's extension (its key). No cookie is read there. */
const PROVEN_PATHS: readonly string[] = ["/api/webhooks/", BROWSER_WORKER_PATH];

/**
 * Refuses changes that another website makes a logged-in browser send, whatever the content type. Browsers say where a
 * request comes from: Sec-Fetch-Site, or Origin in older ones, and a page cannot change either. A request with neither
 * is not from a browser (a script, a server), so it carries no cookie of a victim.
 */
export function csrfProtection(appUrl: string | null): MiddlewareHandler {
  const appHost: string | null = appUrl ? hostOf(appUrl) : null;
  return async (ctx, next) => {
    const { method, path } = ctx.req;
    if (SAFE_METHODS.has(method) || PROVEN_PATHS.some((proven) => path.startsWith(proven)) || sameSite(ctx, appHost))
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
