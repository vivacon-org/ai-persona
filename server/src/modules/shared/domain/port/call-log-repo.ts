/** Counts AI calls per model for the rate limiter. */
export interface CallLogRepo {
  count(model: string, since: number): Promise<number>;
  countAll(since: number): Promise<Record<string, number>>;
  oldestSince(model: string, since: number): Promise<number | null>;
  add(model: string, at: number): Promise<void>;
  prune(before: number): Promise<void>;
}
