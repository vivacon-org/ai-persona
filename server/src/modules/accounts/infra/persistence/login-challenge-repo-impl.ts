import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { LoginChallengeRepo } from "@/modules/accounts/domain/port/login-challenge-repo";

export class LoginChallengeRepoImpl implements LoginChallengeRepo {
  constructor(private db: Database) {}
  async create(challenge: { id: string; userId: string; expiresAt: number }): Promise<void> {
    await this.db.run(
      "INSERT INTO login_challenges (id, user_id, expires_at) VALUES (?, ?, ?)",
      challenge.id,
      challenge.userId,
      challenge.expiresAt,
    );
  }
  async find(id: string, now: number): Promise<string | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT user_id FROM login_challenges WHERE id = ? AND expires_at > ?",
      id,
      now,
    );
    return row ? String(row.user_id) : null;
  }
  async consume(id: string, now: number): Promise<boolean> {
    return Boolean(
      await this.db.get("DELETE FROM login_challenges WHERE id = ? AND expires_at > ? RETURNING user_id", id, now),
    );
  }
  async removeForUser(userId: string): Promise<void> {
    await this.db.run("DELETE FROM login_challenges WHERE user_id = ?", userId);
  }
  async pruneExpired(now: number): Promise<void> {
    await this.db.run("DELETE FROM login_challenges WHERE expires_at <= ?", now);
  }
}
