import type { LogData, LogLevel } from "../../../shared/domain/valueobject/log-level";
import type { Sql } from "../../../shared/infra/persistence/sqlite";
import type { LogRow } from "./model/log-row";

/** The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike. */
export class SqliteLogRepo {
  constructor(private db: Sql) {}
  async add(entry: Omit<LogRow, "data"> & { data?: LogData }): Promise<void> {
    await this.db.run(
      "INSERT INTO logs (at, level, msg, data) VALUES (?,?,?,?)",
      entry.at,
      entry.level,
      entry.msg.slice(0, 2000),
      entry.data ? JSON.stringify(entry.data) : null,
    );
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    const rows: import("../../../shared/infra/persistence/sqlite").SqlRow[] = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE at >= ? AND level IN (${levels.map(() => "?").join(",")}) ORDER BY at DESC, rowid DESC LIMIT ?`,
      since,
      ...levels,
      limit,
    );
    return rows.map((row) => ({
      at: row.at as number,
      level: row.level as LogLevel,
      msg: row.msg as string,
      data: row.data ? (JSON.parse(row.data as string) as LogData) : null,
    }));
  }
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM logs WHERE at < ?", before);
  }
}
