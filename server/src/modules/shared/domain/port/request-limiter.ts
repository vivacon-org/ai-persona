/** Counts requests per visitor. In memory on Node, Cloudflare's own counter on the Worker: never the database. */
export interface RequestLimiter {
  /** Counts one request; false when this key already used up its minute. */
  allow(key: string): Promise<boolean>;
}
