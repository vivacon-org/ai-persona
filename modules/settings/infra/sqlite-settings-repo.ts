import type { SettingsStore } from "../../shared/domain/settings-store";
import type { Sql } from "../../shared/infra/sqlite";

/** Key/value settings. Secret values are stored already encrypted by the caller. */
export class SqliteSettings implements SettingsStore {
  constructor(private db: Sql) {}
  async get(key: string): Promise<string | null> {
    return ((await this.db.get("SELECT value FROM settings WHERE key = ?", key))?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string) {
    await this.db.run("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", key, value, Date.now());
  }
  async delete(key: string) {
    await this.db.run("DELETE FROM settings WHERE key = ?", key);
  }
  async list(prefix: string) {
    const rows = await this.db.all("SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?", prefix.length, prefix);
    return Object.fromEntries(rows.map((r) => [r.key as string, r.value as string]));
  }
}

export interface LogRow {
  at: number;
  level: "info" | "warn" | "error";
  msg: string;
  data: Record<string, unknown> | null;
}

/** The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike. */
export class SqliteLogRepo {
  constructor(private db: Sql) {}
  async add(e: Omit<LogRow, "data"> & { data?: Record<string, unknown> }) {
    await this.db.run("INSERT INTO logs (at, level, msg, data) VALUES (?,?,?,?)", e.at, e.level, e.msg.slice(0, 2000), e.data ? JSON.stringify(e.data) : null);
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    const rows = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE at >= ? AND level IN (${levels.map(() => "?").join(",")}) ORDER BY at DESC, rowid DESC LIMIT ?`,
      since, ...levels, limit);
    return rows.map((r) => ({ at: r.at, level: r.level, msg: r.msg, data: r.data ? JSON.parse(r.data) : null }));
  }
  async prune(before: number) {
    await this.db.run("DELETE FROM logs WHERE at < ?", before);
  }
}
