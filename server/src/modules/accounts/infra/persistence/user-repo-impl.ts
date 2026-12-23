import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";
import type { UserRepo } from "@/modules/accounts/domain/port/user-repo";

const USER_COLUMNS: string = "id, persona_id, email, password_hash, created_at, updated_at";

/** Everything else that belongs to a user (personas.test.ts compares this list with the database). */
export const USER_TABLES: readonly string[] = [
  "login_challenges",
  "password_resets",
  "personas",
  "sessions",
  "user_recovery_codes",
  "user_two_factor",
];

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
          sql: `INSERT INTO users (${USER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`,
          params: [user.id, user.personaId, user.email, user.passwordHash, user.createdAt, user.updatedAt],
        },
      ]);
      return true;
    } catch (error) {
      // Two sign-ups with the same email at once: the unique index refuses the second one.
      if (/UNIQUE/i.test(String(error))) return false;
      throw error;
    }
  }
  async setPassword(id: string, passwordHash: string, now: number): Promise<void> {
    await this.db.run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", passwordHash, now, id);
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
  async remove(id: string, now: number): Promise<void> {
    await this.db.batch([
      {
        sql: "INSERT INTO deleted_personas (persona_id, deleted_at) SELECT id, ? FROM personas WHERE user_id = ?",
        params: [now, id],
      },
      ...USER_TABLES.map((table) => ({ sql: `DELETE FROM ${table} WHERE user_id = ?`, params: [id] })),
      { sql: "DELETE FROM users WHERE id = ?", params: [id] },
    ]);
  }
}

const toUser: (row: SqlRow) => User = (row: SqlRow): User => ({
  id: String(row.id),
  personaId: String(row.persona_id),
  email: String(row.email),
  passwordHash: String(row.password_hash),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});
