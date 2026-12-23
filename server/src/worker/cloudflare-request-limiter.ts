import type { RateLimit } from "@cloudflare/workers-types";
import type { RequestLimiter } from "@/modules/shared/domain/port/request-limiter";

/** Cloudflare's rate limiting binding (limit and period: wrangler.jsonc). Approximate, counted per Cloudflare location. */
export class CloudflareRequestLimiter implements RequestLimiter {
  constructor(private binding: RateLimit) {}

  async allow(key: string): Promise<boolean> {
    try {
      return (await this.binding.limit({ key })).success;
    } catch {
      return true; // a broken counter must not take the app down
    }
  }
}
