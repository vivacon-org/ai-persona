import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { SessionRepo } from "@/modules/accounts/domain/port/session-repo";
import type { SessionInfo } from "@/modules/accounts/domain/valueobject/session-info";
import type { SessionNew } from "@/modules/accounts/domain/valueobject/session-new";

export class SessionRepoImpl implements SessionRepo {
  constructor(private db: Database) {}
  async create(session: SessionNew): Promise<void> {
    await this.db.run(
      "INSERT INTO sessions (id, user_id, persona_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)",
      session.id,
      session.userId,
      session.personaId,
      session.createdAt,
      session.expiresAt,
      session.userAgent,
    );
  }
  /** One query: the session, its user (who still owns the persona) and the persona's keys version. */
  async find(id: string, now: number): Promise<SessionInfo | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT s.id, s.user_id, s.persona_id, s.expires_at, u.email, t.keys_version
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN personas t ON t.id = s.persona_id AND t.user_id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
      id,
      now,
    );
    return row
      ? {
          sessionId: String(row.id),
          userId: String(row.user_id),
          personaId: String(row.persona_id),
          email: String(row.email),
          keysVersion: Number(row.keys_version ?? 0),
          expiresAt: Number(row.expires_at),
        }
      : null;
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM sessions WHERE id = ?", id);
  }
  async removeForUser(userId: string, exceptId?: string): Promise<void> {
    if (exceptId) await this.db.run("DELETE FROM sessions WHERE user_id = ? AND id <> ?", userId, exceptId);
    else await this.db.run("DELETE FROM sessions WHERE user_id = ?", userId);
  }
  async pruneExpired(now: number): Promise<void> {
    await this.db.run("DELETE FROM sessions WHERE expires_at <= ?", now);
  }
}
