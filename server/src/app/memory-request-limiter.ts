import type { RequestLimiter } from "@/modules/shared/domain/port/request-limiter";

/** Keys remembered per period, so a flood from very many addresses cannot fill the memory. */
const MAX_KEYS = 50_000;

/** Counts in this process, in fixed periods. For Node, where one process answers every request. */
export class MemoryRequestLimiter implements RequestLimiter {
  private counts: Map<string, number> = new Map();
  private period: number = 0;

  constructor(
    private limit: number,
    private periodMs: number,
    private now: () => number = Date.now,
  ) {}

  async allow(key: string): Promise<boolean> {
    const period: number = Math.floor(this.now() / this.periodMs);
    if (period !== this.period) {
      this.period = period;
      this.counts.clear();
    }
    const count: number = this.counts.get(key) ?? 0;
    if (count >= this.limit) return false;
    if (count > 0 || this.counts.size < MAX_KEYS) this.counts.set(key, count + 1);
    return true;
  }
}
