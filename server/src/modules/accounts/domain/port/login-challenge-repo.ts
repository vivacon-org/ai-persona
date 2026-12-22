/** Logins whose password was right and that wait for the second factor. */
export interface LoginChallengeRepo {
  create(challenge: { id: string; userId: string; expiresAt: number }): Promise<void>;
  /** The user of a challenge, or null when unknown or expired. */
  find(id: string, now: number): Promise<string | null>;
  /** Ends a challenge, atomically: false when it is already gone. */
  consume(id: string, now: number): Promise<boolean>;
  removeForUser(userId: string): Promise<void>;
  pruneExpired(now: number): Promise<void>;
}
