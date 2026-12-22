import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { PersonaKeyChanges, PersonaKeyRepo } from "@/modules/accounts/domain/port/persona-key-repo";

export class PersonaKeyRepoImpl implements PersonaKeyRepo {
  constructor(private db: Database) {}
  async list(personaId: string): Promise<Record<string, string>> {
    const rows = await this.db.all(
      "SELECT name, value FROM persona_keys WHERE persona_id = ? ORDER BY name",
      personaId,
    );
    return Object.fromEntries(rows.map((row) => [String(row.name), String(row.value)]));
  }
  async update(changes: PersonaKeyChanges, now: number): Promise<void> {
    await this.db.batch(
      Object.entries(changes).flatMap(([personaId, keys]) => [
        ...Object.entries(keys).map(([name, encrypted]) =>
          encrypted === null
            ? { sql: "DELETE FROM persona_keys WHERE persona_id = ? AND name = ?", params: [personaId, name] }
            : {
                sql: `INSERT INTO persona_keys (persona_id, name, value, updated_at) VALUES (?, ?, ?, ?)
                  ON CONFLICT (persona_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
                params: [personaId, name, encrypted, now],
              },
        ),
        { sql: "UPDATE personas SET keys_version = keys_version + 1 WHERE id = ?", params: [personaId] },
      ]),
    );
  }
}
