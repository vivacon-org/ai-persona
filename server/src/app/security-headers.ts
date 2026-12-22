import type { MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";

/**
 * The page runs only its own scripts and styles, talks only to its own server, and cannot be framed. Pictures and videos
 * may come from any https address: posts link to the networks' own, changing, file servers.
 */
const PAGE_POLICY: string = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** API answers and media files are never pages: nothing in them may run, even when one is opened as a page. */
const DATA_POLICY: string =
  "default-src 'none'; img-src 'self'; media-src 'self'; base-uri 'none'; frame-ancestors 'none'";

const DATA_PATH: RegExp = /^\/(?:api|media|pub)\//;

/**
 * Security headers of the web client's files. Cloudflare serves those without the Worker, so client/public/_headers
 * says the same there (security-headers.test.ts compares the two).
 */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": PAGE_POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

export function securityHeaders(): MiddlewareHandler {
  const defaults: MiddlewareHandler = secureHeaders();
  return async (ctx, next) => {
    await defaults(ctx, next);
    for (const [name, value] of Object.entries(PAGE_HEADERS)) ctx.header(name, value);
    if (!DATA_PATH.test(ctx.req.path)) return;
    ctx.header("Content-Security-Policy", DATA_POLICY);
    // Private data: kept by no cache unless the route says how.
    if (ctx.req.path.startsWith("/api/") && !ctx.res.headers.has("Cache-Control"))
      ctx.header("Cache-Control", "no-store");
  };
}
