import type { LogData, LogLevel } from "@/modules/shared/domain/valueobject/log-level";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { LogRepo } from "@/modules/settings/domain/port/log-repo";
import type { LogRow } from "@/modules/settings/domain/valueobject/log-row";

/**
 * The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike.
 * tenantId null: platform lines (cron, sign-up), never shown to a tenant.
 */
export class LogRepoImpl implements LogRepo {
  constructor(
    private db: Database,
    private tenantId: string | null,
  ) {}
  async add(entry: Omit<LogRow, "data"> & { data?: LogData }): Promise<void> {
    await this.db.run(
      "INSERT INTO logs (tenant_id, at, level, msg, data) VALUES (?,?,?,?,?)",
      this.tenantId,
      entry.at,
      entry.level,
      entry.msg.slice(0, 2000),
      entry.data ? JSON.stringify(entry.data) : null,
    );
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    if (this.tenantId === null) return [];
    const rows: SqlRow[] = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE tenant_id = ? AND at >= ? AND level IN (${levels.map(() => "?").join(",")})
       ORDER BY at DESC, rowid DESC LIMIT ?`,
      this.tenantId,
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
  /** Platform housekeeping: old lines of every tenant at once (index logs_at). */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM logs WHERE at < ? /* all tenants */", before);
  }
}
