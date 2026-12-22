import type { ThrottlePolicy } from "@/modules/accounts/domain/valueobject/throttle-policy";

export interface ThrottleRepo {
  /**
   * Counts one attempt and locks when it is one too many, in one atomic step. While locked nothing is counted.
   * lockedUntil is null when the attempt may go on.
   */
  attempt(id: string, policy: ThrottlePolicy, now: number): Promise<{ attempts: number; lockedUntil: number | null }>;
  /** Takes one attempt back (it was a good one). */
  giveBack(id: string): Promise<void>;
  clear(id: string): Promise<void>;
  pruneExpired(now: number): Promise<void>;
}
