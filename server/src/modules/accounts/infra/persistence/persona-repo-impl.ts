import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { PersonaRepo } from "@/modules/accounts/domain/port/persona-repo";

export class PersonaRepoImpl implements PersonaRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Persona | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT id, user_id, name, keys_version, created_at FROM personas WHERE id = ?",
      id,
    );
    return row ? toPersona(row) : null;
  }
  async listIds(): Promise<string[]> {
    return (await this.db.all("SELECT id FROM personas ORDER BY created_at, id")).map((row) => String(row.id));
  }
  async listForUser(userId: string): Promise<Persona[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT id, user_id, name, keys_version, created_at FROM personas WHERE user_id = ? ORDER BY created_at, id",
      userId,
    );
    return rows.map(toPersona);
  }
  async create(persona: Persona & { userId: string }, max: number): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      `INSERT INTO personas (id, user_id, name, keys_version, created_at)
       SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM personas WHERE user_id = ?) < ?
         AND EXISTS (SELECT 1 FROM users WHERE id = ?) RETURNING id`,
      persona.id,
      persona.userId,
      persona.name,
      persona.keysVersion,
      persona.createdAt,
      persona.userId,
      max,
      persona.userId,
    );
    return Boolean(row);
  }
  async rename(id: string, name: string): Promise<void> {
    await this.db.run("UPDATE personas SET name = ? WHERE id = ?", name, id);
  }
  async remove(id: string, userId: string, keepId: string, now: number): Promise<boolean> {
    // The first statement decides, the others only run on what it wrote (one transaction).
    const [removed] = await this.db.batch([
      {
        sql: `INSERT INTO deleted_personas (persona_id, deleted_at)
          SELECT gone.id, ? FROM personas gone JOIN personas kept ON kept.user_id = gone.user_id AND kept.id <> gone.id
          WHERE gone.id = ? AND gone.user_id = ? AND kept.id = ?`,
        params: [now, id, userId, keepId],
      },
      {
        sql: "DELETE FROM personas WHERE id = ? AND id IN (SELECT persona_id FROM deleted_personas)",
        params: [id],
      },
      ...["sessions", "users"].map((table) => ({
        sql: `UPDATE ${table} SET persona_id = ? WHERE persona_id = ? AND persona_id IN (SELECT persona_id FROM deleted_personas)`,
        params: [keepId, id],
      })),
    ]);
    return Boolean(removed);
  }
  async listDeleted(): Promise<{ id: string; deletedAt: number }[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT persona_id, deleted_at FROM deleted_personas ORDER BY deleted_at, persona_id",
    );
    return rows.map((row) => ({ id: String(row.persona_id), deletedAt: Number(row.deleted_at) }));
  }
  async forgetDeleted(id: string): Promise<void> {
    await this.db.run("DELETE FROM deleted_personas WHERE persona_id = ?", id);
  }
  async siblingIds(id: string): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT id FROM personas WHERE id = ? OR user_id = (SELECT user_id FROM personas WHERE id = ?) ORDER BY created_at, id",
      id,
      id,
    );
    return rows.map((row) => String(row.id));
  }
}

const toPersona: (row: SqlRow) => Persona = (row: SqlRow): Persona => ({
  id: String(row.id),
  userId: row.user_id === null || row.user_id === undefined ? null : String(row.user_id),
  name: String(row.name),
  keysVersion: Number(row.keys_version ?? 0),
  createdAt: Number(row.created_at),
});
