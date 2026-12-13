import type { LogData } from "../../shared/domain/logger";
import type { Sql } from "../../shared/infra/sqlite";

export interface LogRow {
  at: number;
  level: "info" | "warn" | "error";
  msg: string;
  data: LogData | null;
}

/** The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike. */
export class SqliteLogRepo {
  constructor(private db: Sql) {}
  async add(e: Omit<LogRow, "data"> & { data?: LogData }): Promise<void> {
    await this.db.run("INSERT INTO logs (at, level, msg, data) VALUES (?,?,?,?)", e.at, e.level, e.msg.slice(0, 2000), e.data ? JSON.stringify(e.data) : null);
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    const rows = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE at >= ? AND level IN (${levels.map(() => "?").join(",")}) ORDER BY at DESC, rowid DESC LIMIT ?`,
      since, ...levels, limit);
    return rows.map((r) => ({
      at: r.at as number,
      level: r.level as "info" | "warn" | "error",
      msg: r.msg as string,
      data: r.data ? (JSON.parse(r.data as string) as LogData) : null,
    }));
  }
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM logs WHERE at < ?", before);
  }
}
