/** Per-model rate limiter contract. */
export interface QuotaLimiter {
  acquire(model: string): Promise<void>;
  usedToday(model: string): Promise<number>;
  prune(before: number): Promise<void>;
}
