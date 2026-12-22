import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { TwoFactor } from "@/modules/accounts/domain/entity/two-factor";
import type { TwoFactorRepo } from "@/modules/accounts/domain/port/two-factor-repo";

type Statement = { sql: string; params: SqlValue[] };

/** Platform tables (not persona data): two-factor login belongs to the user. */
export class TwoFactorRepoImpl implements TwoFactorRepo {
  constructor(private db: Database) {}
  async find(userId: string): Promise<TwoFactor | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT user_id, secret, last_step, enabled_at FROM user_two_factor WHERE user_id = ?",
      userId,
    );
    return row
      ? {
          userId: String(row.user_id),
          secret: String(row.secret),
          lastStep: Number(row.last_step),
          enabledAt: row.enabled_at === null ? null : Number(row.enabled_at),
        }
      : null;
  }
  async savePending(userId: string, secret: string, now: number): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      `INSERT INTO user_two_factor (user_id, secret, last_step, enabled_at, created_at) VALUES (?, ?, 0, NULL, ?)
       ON CONFLICT (user_id) DO UPDATE SET secret = excluded.secret, last_step = 0, created_at = excluded.created_at
         WHERE user_two_factor.enabled_at IS NULL
       RETURNING user_id`,
      userId,
      secret,
      now,
    );
    return Boolean(row);
  }
  async enable(userId: string, step: number, codeHashes: readonly string[], now: number): Promise<void> {
    await this.db.batch([
      {
        sql: "UPDATE user_two_factor SET enabled_at = ?, last_step = ? WHERE user_id = ? AND enabled_at IS NULL",
        params: [now, step, userId],
      },
      ...recoveryCodeStatements(userId, codeHashes),
    ]);
  }
  async useStep(userId: string, step: number): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      "UPDATE user_two_factor SET last_step = ? WHERE user_id = ? AND last_step < ? RETURNING user_id",
      step,
      userId,
      step,
    );
    return Boolean(row);
  }
  async useRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      "DELETE FROM user_recovery_codes WHERE user_id = ? AND code_hash = ? RETURNING user_id",
      userId,
      codeHash,
    );
    return Boolean(row);
  }
  async countRecoveryCodes(userId: string): Promise<number> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT COUNT(*) AS count FROM user_recovery_codes WHERE user_id = ?",
      userId,
    );
    return Number(row?.count ?? 0);
  }
  async replaceRecoveryCodes(userId: string, codeHashes: readonly string[]): Promise<void> {
    await this.db.batch(recoveryCodeStatements(userId, codeHashes));
  }
  async remove(userId: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM user_two_factor WHERE user_id = ?", params: [userId] },
      { sql: "DELETE FROM user_recovery_codes WHERE user_id = ?", params: [userId] },
      { sql: "DELETE FROM login_challenges WHERE user_id = ?", params: [userId] },
    ]);
  }
}

function recoveryCodeStatements(userId: string, codeHashes: readonly string[]): Statement[] {
  return [
    { sql: "DELETE FROM user_recovery_codes WHERE user_id = ?", params: [userId] },
    ...codeHashes.map((hash) => ({
      sql: "INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (?, ?)",
      params: [userId, hash],
    })),
  ];
}
