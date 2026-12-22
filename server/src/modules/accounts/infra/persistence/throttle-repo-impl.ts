import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { ThrottleRepo } from "@/modules/accounts/domain/port/throttle-repo";
import type { ThrottlePolicy } from "@/modules/accounts/domain/valueobject/throttle-policy";

export class ThrottleRepoImpl implements ThrottleRepo {
  constructor(private db: Database) {}
  async attempt(
    id: string,
    policy: ThrottlePolicy,
    now: number,
  ): Promise<{ attempts: number; lockedUntil: number | null }> {
    // One statement, so guesses sent at the same moment cannot all pass before the first one is counted. SET reads the
    // old values. A locked row is not updated, and then nothing is returned.
    const row: SqlRow | undefined = await this.db.get(
      `INSERT INTO auth_throttles (id, failures, locked_until, expires_at) VALUES (?, 1, 0, ?)
       ON CONFLICT (id) DO UPDATE SET
         failures = CASE WHEN expires_at <= ? THEN 1 ELSE failures + 1 END,
         locked_until = CASE
           WHEN expires_at > ? AND failures + 1 >= ? THEN ? + MIN(? * (1 << MIN(failures + 1 - ?, 20)), ?)
           ELSE 0 END,
         expires_at = excluded.expires_at
       WHERE locked_until <= ?
       RETURNING failures`,
      id,
      now + policy.forgetMs,
      now,
      now,
      policy.maxAttempts,
      now,
      policy.lockMs,
      policy.maxAttempts,
      policy.maxLockMs,
      now,
    );
    if (row) return { attempts: Number(row.failures), lockedUntil: null };
    const locked: SqlRow | undefined = await this.db.get(
      "SELECT failures, locked_until FROM auth_throttles WHERE id = ?",
      id,
    );
    return { attempts: Number(locked?.failures ?? 0), lockedUntil: Number(locked?.locked_until ?? now) };
  }
  async giveBack(id: string): Promise<void> {
    await this.db.run("UPDATE auth_throttles SET failures = MAX(failures - 1, 0), locked_until = 0 WHERE id = ?", id);
  }
  async clear(id: string): Promise<void> {
    await this.db.run("DELETE FROM auth_throttles WHERE id = ?", id);
  }
  async pruneExpired(now: number): Promise<void> {
    await this.db.run("DELETE FROM auth_throttles WHERE expires_at <= ?", now);
  }
}
