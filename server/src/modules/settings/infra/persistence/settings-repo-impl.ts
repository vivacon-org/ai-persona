import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { b64u, randomBytes } from "@/modules/shared/infra/config/secrets";

/** Key/value settings. Secret values are stored already encrypted by the caller. */
export class SettingsRepoImpl implements SettingsRepo {
  constructor(private database: Database) {}
  async get(key: string): Promise<string | null> {
    return (
      ((await this.database.get("SELECT value FROM settings WHERE key = ?", key))?.value as string | undefined) ?? null
    );
  }
  async set(key: string, value: string): Promise<void> {
    await this.database.run(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      key,
      value,
      Date.now(),
    );
  }
  async delete(key: string): Promise<void> {
    await this.database.run("DELETE FROM settings WHERE key = ?", key);
  }
  async claim(key: string, maxAgeMs: number): Promise<string | null> {
    const value: string = b64u(randomBytes(16));
    const now: number = Date.now();
    const row: SqlRow | undefined = await this.database.get(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE settings.updated_at <= ? RETURNING key`,
      key,
      value,
      now,
      now - maxAgeMs,
    );
    return row ? value : null;
  }
  async release(key: string, value: string): Promise<void> {
    await this.database.run("DELETE FROM settings WHERE key = ? AND value = ?", key, value);
  }
  async list(prefix: string): Promise<Record<string, string>> {
    const rows: SqlRow[] = await this.database.all(
      "SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?",
      prefix.length,
      prefix,
    );
    return Object.fromEntries(rows.map((row) => [row.key as string, row.value as string]));
  }
}
