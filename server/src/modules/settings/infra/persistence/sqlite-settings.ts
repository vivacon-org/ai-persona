import type { SettingsRepo } from "../../../shared/domain/port/settings-repo";
import type { Sql } from "../../../shared/infra/persistence/sqlite";

/** Key/value settings. Secret values are stored already encrypted by the caller. */
export class SqliteSettings implements SettingsRepo {
  constructor(private db: Sql) {}
  async get(key: string): Promise<string | null> {
    return ((await this.db.get("SELECT value FROM settings WHERE key = ?", key))?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string): Promise<void> {
    await this.db.run(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      key,
      value,
      Date.now(),
    );
  }
  async delete(key: string): Promise<void> {
    await this.db.run("DELETE FROM settings WHERE key = ?", key);
  }
  async list(prefix: string): Promise<Record<string, string>> {
    const rows: import("../../../shared/infra/persistence/sqlite").SqlRow[] = await this.db.all(
      "SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?",
      prefix.length,
      prefix,
    );
    return Object.fromEntries(rows.map((row) => [row.key as string, row.value as string]));
  }
}
