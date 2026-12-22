export interface PasswordResetRepo {
  create(reset: { id: string; userId: string; createdAt: number; expiresAt: number }): Promise<void>;
  /** created_at of the newest reset of this user, or null. */
  latestFor(userId: string): Promise<number | null>;
  /** Marks the reset used and returns its user, atomically; null when unknown, expired or already used. */
  consume(id: string, now: number): Promise<string | null>;
  pruneExpired(now: number): Promise<void>;
}
