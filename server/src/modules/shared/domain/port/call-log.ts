/** Counts AI calls per model for the rate limiter. */
export interface CallLog {
  count(model: string, since: number): Promise<number>;
  oldestSince(model: string, since: number): Promise<number | null>;
  add(model: string, at: number): Promise<void>;
  prune(before: number): Promise<void>;
}
