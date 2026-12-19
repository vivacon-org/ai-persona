/** Per-model rate limiter contract. */
export interface QuotaLimiter {
  acquire(model: string): Promise<void>;
  usedToday(model: string): Promise<number>;
  usedTodayAll(): Promise<Record<string, number>>;
  prune(before: number): Promise<void>;
}
