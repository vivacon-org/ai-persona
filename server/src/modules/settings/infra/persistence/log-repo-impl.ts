import type { LogData, LogLevel } from "@/modules/shared/domain/valueobject/log-level";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { LogRepo } from "@/modules/settings/domain/port/log-repo";
import type { LogRow } from "@/modules/settings/domain/valueobject/log-row";

/**
 * The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike.
 * personaId null: platform lines (cron, sign-up), never shown to a persona.
 */
export class LogRepoImpl implements LogRepo {
  constructor(
    private db: Database,
    private personaId: string | null,
  ) {}
  async add(entry: Omit<LogRow, "data"> & { data?: LogData }): Promise<void> {
    await this.db.run(
      "INSERT INTO logs (persona_id, at, level, msg, data) VALUES (?,?,?,?,?)",
      this.personaId,
      entry.at,
      entry.level,
      entry.msg.slice(0, 2000),
      entry.data ? JSON.stringify(entry.data) : null,
    );
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    if (this.personaId === null) return [];
    const rows: SqlRow[] = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE persona_id = ? AND at >= ? AND level IN (${levels.map(() => "?").join(",")})
       ORDER BY at DESC, rowid DESC LIMIT ?`,
      this.personaId,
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
  /** Platform housekeeping: old lines of every persona at once (index logs_at). */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM logs WHERE at < ? /* all personas */", before);
  }
}
