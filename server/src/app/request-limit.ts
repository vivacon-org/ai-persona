import { clientNetwork } from "@/modules/accounts";
import type { RequestLimiter } from "@/modules/shared/domain/port/request-limiter";

/**
 * Requests one network may send per period. High: an office shares one address, and one page of pictures is a hundred
 * requests. server/wrangler.jsonc repeats the numbers of both limits for Cloudflare; a test keeps them equal.
 */
export const REQUEST_LIMIT = { requests: 600, periodSeconds: 60 } as const;

/** Requests to the API one login (a user on a device) may send per period; without a login, one network. */
export const USER_REQUEST_LIMIT = { requests: 50, periodSeconds: 60 } as const;

/** Files the pages show, many at once. They count for the network only, like everything under /media. */
const API_FILES: RegExp = /^\/api\/watermark\/(?:custom\/)?(?:items\/[^/]+\/thumb|media\/.+)$/;

/** Longer than any session token of ours: not worth hashing. */
const MAX_TOKEN = 200;

function tooManyRequests(periodSeconds: number): Response {
  return Response.json(
    { error: "Too many requests. Wait a minute and try again." },
    { status: 429, headers: { "Retry-After": String(periodSeconds), "Cache-Control": "no-store" } },
  );
}

/**
 * The 429 answer for a network that sends too much, or null when the request may go on. Runs before anything that
 * costs database, CPU or memory. An unknown or local address is not counted. Not logged: a flood would fill the log.
 */
export async function refuseFlood(
  limiter: RequestLimiter | null,
  ip: string | null,
  pathname: string,
): Promise<Response | null> {
  const network: string | null = clientNetwork(ip);
  if (!limiter || network === null) return null;
  // Webhooks have their own count, so a busy provider and the visitors never use up each other's.
  const group: string = pathname.startsWith("/api/webhooks/") ? "webhook" : "app";
  return (await limiter.allow(`${group}:${network}`)) ? null : tooManyRequests(REQUEST_LIMIT.periodSeconds);
}

/**
 * The 429 answer for one user on one device that sends too much, or null. Counted by the session cookie without looking
 * it up. Made-up cookies get a count each, but never more than refuseFlood lets their network send.
 */
export async function refuseBusyUser(
  limiter: RequestLimiter | null,
  sessionToken: string | undefined,
  ip: string | null,
  method: string,
  pathname: string,
): Promise<Response | null> {
  if (!limiter || !pathname.startsWith("/api/") || pathname.startsWith("/api/webhooks/")) return null;
  if (method === "GET" && API_FILES.test(pathname)) return null;
  const who: string | null =
    sessionToken && sessionToken.length <= MAX_TOKEN ? await fingerprint(sessionToken) : clientNetwork(ip);
  if (who === null || (await limiter.allow(`user:${who}`))) return null;
  return tooManyRequests(USER_REQUEST_LIMIT.periodSeconds);
}

/** The counter never holds a token that could log somebody in. */
async function fingerprint(token: string): Promise<string> {
  const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
