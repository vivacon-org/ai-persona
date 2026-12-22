import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { PasswordResetRepo } from "@/modules/accounts/domain/port/password-reset-repo";

export class PasswordResetRepoImpl implements PasswordResetRepo {
  constructor(private db: Database) {}
  async create(reset: { id: string; userId: string; createdAt: number; expiresAt: number }): Promise<void> {
    await this.db.run(
      "INSERT INTO password_resets (id, user_id, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)",
      reset.id,
      reset.userId,
      reset.createdAt,
      reset.expiresAt,
    );
  }
  async latestFor(userId: string): Promise<number | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT created_at FROM password_resets WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 1",
      userId,
    );
    return row ? Number(row.created_at) : null;
  }
  async consume(id: string, now: number): Promise<string | null> {
    const row: SqlRow | undefined = await this.db.get(
      "UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id",
      now,
      id,
      now,
    );
    return row ? String(row.user_id) : null;
  }
  async pruneExpired(before: number): Promise<void> {
    await this.db.run("DELETE FROM password_resets WHERE expires_at <= ?", before);
  }
}
