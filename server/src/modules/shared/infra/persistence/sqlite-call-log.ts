import type { CallLog } from "../../domain/port/call-log";
import type { Database } from "./sqlite";

/** Counts AI calls per model for the rate limiter. */
export class SqliteCallLog implements CallLog {
  constructor(private db: Database) {}
  async count(model: string, since: number): Promise<number> {
    return Number(
      (await this.db.get("SELECT COUNT(*) AS n FROM api_calls WHERE model = ? AND at >= ?", model, since))?.n ?? 0,
    );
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
