import type { CallLogRepo } from "@/modules/shared/domain/port/call-log-repo";
import type { Database } from "./model/database";

/** Counts AI calls per model for the rate limiter. */
export class CallLogRepoImpl implements CallLogRepo {
  constructor(private db: Database) {}
  async count(model: string, since: number): Promise<number> {
    return Number(
      (await this.db.get("SELECT COUNT(*) AS n FROM api_calls WHERE model = ? AND at >= ?", model, since))?.n ?? 0,
    );
  }
  async countAll(since: number): Promise<Record<string, number>> {
    const rows: import("./model/database").SqlRow[] = await this.db.all(
      "SELECT model, COUNT(*) AS n FROM api_calls WHERE at >= ? GROUP BY model",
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
      ((await this.db.get("SELECT MIN(at) AS t FROM api_calls WHERE model = ? AND at >= ?", model, since))?.t as
        number | null) ?? null
    );
  }
  async add(model: string, at: number): Promise<void> {
    await this.db.run("INSERT INTO api_calls VALUES (?,?)", model, at);
  }
  /** The limiter looks back one day at most (per minute, per Pacific day), so older rows are never read. */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM api_calls WHERE at < ?", before);
  }
}
