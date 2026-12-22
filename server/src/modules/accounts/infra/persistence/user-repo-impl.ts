import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";
import type { UserRepo } from "@/modules/accounts/domain/port/user-repo";

const USER_COLUMNS: string =
  "id, persona_id, email, password_hash, failed_logins, locked_until, created_at, updated_at";

/** Platform table (not persona data): users are looked up by email before anyone knows their persona. */
export class UserRepoImpl implements UserRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<User | null> {
    const row: SqlRow | undefined = await this.db.get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id);
    return row ? toUser(row) : null;
  }
  async findByEmail(email: string): Promise<User | null> {
    const row: SqlRow | undefined = await this.db.get(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`, email);
    return row ? toUser(row) : null;
  }
  async create(user: User, persona: Persona | null): Promise<boolean> {
    if (await this.findByEmail(user.email)) return false;
    try {
      await this.db.batch([
        ...(persona
          ? [
              {
                // The owner persona can exist before its account (migration 0024): it only gets its user here.
                sql: `INSERT INTO personas (id, user_id, name, keys_version, created_at) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id WHERE personas.user_id IS NULL`,
                params: [persona.id, user.id, persona.name, persona.keysVersion, persona.createdAt],
              },
            ]
          : []),
        {
          sql: `INSERT INTO users (${USER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            user.id,
            user.personaId,
            user.email,
            user.passwordHash,
            user.failedLogins,
            user.lockedUntil,
            user.createdAt,
            user.updatedAt,
          ],
        },
      ]);
      return true;
    } catch (error) {
      // Two sign-ups with the same email at once: the unique index refuses the second one.
      if (/UNIQUE/i.test(String(error))) return false;
      throw error;
    }
  }
  async recordFailure(id: string, maxFailures: number, lockUntil: number, now: number): Promise<void> {
    // One statement, so parallel wrong guesses cannot overwrite each other's count (SET reads the old values).
    await this.db.run(
      `UPDATE users SET
         failed_logins = CASE WHEN failed_logins + 1 >= ? THEN 0 ELSE failed_logins + 1 END,
         locked_until = CASE WHEN failed_logins + 1 >= ? THEN ? ELSE locked_until END,
         updated_at = ?
       WHERE id = ?`,
      maxFailures,
      maxFailures,
      lockUntil,
      now,
      id,
    );
  }
  async clearFailures(id: string, now: number): Promise<void> {
    await this.db.run("UPDATE users SET failed_logins = 0, locked_until = 0, updated_at = ? WHERE id = ?", now, id);
  }
  async setPassword(id: string, passwordHash: string, now: number): Promise<void> {
    await this.db.run(
      "UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = 0, updated_at = ? WHERE id = ?",
      passwordHash,
      now,
      id,
    );
  }
  async setPersona(id: string, personaId: string, now: number): Promise<void> {
    await this.db.run("UPDATE users SET persona_id = ?, updated_at = ? WHERE id = ?", personaId, now, id);
  }
  async setEmail(id: string, email: string, now: number): Promise<boolean> {
    const other: User | null = await this.findByEmail(email);
    if (other && other.id !== id) return false;
    await this.db.run("UPDATE users SET email = ?, updated_at = ? WHERE id = ?", email, now, id);
    return true;
  }
}

const toUser: (row: SqlRow) => User = (row: SqlRow): User => ({
  id: String(row.id),
  personaId: String(row.persona_id),
  email: String(row.email),
  passwordHash: String(row.password_hash),
  failedLogins: Number(row.failed_logins ?? 0),
  lockedUntil: Number(row.locked_until ?? 0),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});
