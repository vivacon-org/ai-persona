import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { b64u, randomBytes } from "@/modules/shared/infra/config/secrets";

/** Key/value settings of one persona. Secret values are stored already encrypted by the caller. */
export class SettingsRepoImpl implements SettingsRepo {
  constructor(
    private database: Database,
    private personaId: string,
  ) {}
  async get(key: string): Promise<string | null> {
    return (
      ((await this.database.get("SELECT value FROM settings WHERE persona_id = ? AND key = ?", this.personaId, key))
        ?.value as string | undefined) ?? null
    );
  }
  async set(key: string, value: string): Promise<void> {
    await this.database.run(
      `INSERT INTO settings (persona_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(persona_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      this.personaId,
      key,
      value,
      Date.now(),
    );
  }
  async delete(key: string): Promise<void> {
    await this.database.run("DELETE FROM settings WHERE persona_id = ? AND key = ?", this.personaId, key);
  }
  async claim(key: string, maxAgeMs: number): Promise<string | null> {
    const value: string = b64u(randomBytes(16));
    const now: number = Date.now();
    const row: SqlRow | undefined = await this.database.get(
      `INSERT INTO settings (persona_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(persona_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE settings.updated_at <= ? RETURNING key`,
      this.personaId,
      key,
      value,
      now,
      now - maxAgeMs,
    );
    return row ? value : null;
  }
  async release(key: string, value: string): Promise<void> {
    await this.database.run(
      "DELETE FROM settings WHERE persona_id = ? AND key = ? AND value = ?",
      this.personaId,
      key,
      value,
    );
  }
  async list(prefix: string): Promise<Record<string, string>> {
    const rows: SqlRow[] = await this.database.all(
      "SELECT key, value FROM settings WHERE persona_id = ? AND substr(key, 1, ?) = ? ORDER BY key",
      this.personaId,
      prefix.length,
      prefix,
    );
    return Object.fromEntries(rows.map((row) => [row.key as string, row.value as string]));
  }
}
