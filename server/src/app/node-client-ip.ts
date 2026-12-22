import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/**
 * The address of a request on Node: the connection's own, or the one a trusted proxy writes in `header`
 * (CLIENT_IP_HEADER). Without a proxy that header is the client's to choose, so it is only read when set.
 */
export function nodeClientIp(header: string | null): (ctx: Context) => string | null {
  return (ctx) => {
    // Of "client, proxy1, proxy2" only the last was written by our own proxy.
    if (header) return ctx.req.header(header)?.split(",").at(-1)?.trim() || null;
    try {
      return getConnInfo(ctx).remote.address ?? null;
    } catch {
      return null; // no connection (a request made inside the process)
    }
  };
}
