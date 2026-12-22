import type { CallLogRepo } from "@/modules/shared/domain/port/call-log-repo";
import type { Database, SqlRow } from "./model/database";

/** The account's personas share one AI key, so its quota is counted over all of them. Takes the persona id twice. */
const ACCOUNT_CALLS =
  "persona_id IN (SELECT id FROM personas WHERE id = ? OR user_id = (SELECT user_id FROM personas WHERE id = ?))";

/** Counts AI calls per model for the rate limiter. Each call is written, and pruned, under its own persona. */
export class CallLogRepoImpl implements CallLogRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async count(model: string, since: number): Promise<number> {
    return Number(
      (
        await this.db.get(
          `SELECT COUNT(*) AS n FROM api_calls WHERE ${ACCOUNT_CALLS} AND model = ? AND at >= ?`,
          this.personaId,
          this.personaId,
          model,
          since,
        )
      )?.n ?? 0,
    );
  }
  async countAll(since: number): Promise<Record<string, number>> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT model, COUNT(*) AS n FROM api_calls WHERE ${ACCOUNT_CALLS} AND at >= ? GROUP BY model`,
      this.personaId,
      this.personaId,
      since,
    );
    const counts: Record<string, number> = {};
    for (const row of rows) {
      counts[String(row.model)] = Number(row.n ?? 0);
    }
    return counts;
  }
  async oldestSince(model: string, since: number): Promise<number | null> {
    return (
      ((
        await this.db.get(
          `SELECT MIN(at) AS t FROM api_calls WHERE ${ACCOUNT_CALLS} AND model = ? AND at >= ?`,
          this.personaId,
          this.personaId,
          model,
          since,
        )
      )?.t as number | null) ?? null
    );
  }
  async add(model: string, at: number): Promise<void> {
    await this.db.run("INSERT INTO api_calls (persona_id, model, at) VALUES (?,?,?)", this.personaId, model, at);
  }
  /** The limiter looks back one day at most (per minute, per Pacific day), so older rows are never read. */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM api_calls WHERE persona_id = ? AND at < ?", this.personaId, before);
  }
}
