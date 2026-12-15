import type { Database } from "../../../shared/infra/persistence/model/database";
import type { HashtagCache } from "../../domain/port/hashtag-cache";

/** Instagram allows 30 different hashtags per 7 days; known ids are reused for free. */
export class SqliteHashtagCache implements HashtagCache {
  static readonly weeklyLimit: 30 = 30;
  constructor(private db: Database) {}
  async id(name: string): Promise<string | null> {
    return (
      ((await this.db.get("SELECT ig_id FROM hashtags WHERE name = ?", name))?.ig_id as string | undefined) ?? null
    );
  }
  async usedSince(since: number): Promise<number> {
    return Number(
      (await this.db.get("SELECT COUNT(*) AS n FROM hashtags WHERE MAX(created_at, COALESCE(used_at, 0)) >= ?", since))
        ?.n ?? 0,
    );
  }
  async window(since: number, week: number): Promise<{ name: string; lastUsedAt: number; freeAt: number }[]> {
    return (
      await this.db.all(
        `SELECT name, MAX(created_at, COALESCE(used_at, 0)) AS last FROM hashtags
      WHERE MAX(created_at, COALESCE(used_at, 0)) >= ? ORDER BY last, name`,
        since,
      )
    ).map((row) => ({ name: row.name as string, lastUsedAt: row.last as number, freeAt: (row.last as number) + week }));
  }
  async save(name: string, igId: string, at: number): Promise<void> {
    await this.db.run(
      "INSERT OR REPLACE INTO hashtags (name, ig_id, created_at, used_at) VALUES (?,?,?,?)",
      name,
      igId,
      at,
      at,
    );
  }
  async markUsed(name: string, at: number): Promise<void> {
    await this.db.run("UPDATE hashtags SET used_at = ? WHERE name = ?", at, name);
  }
}
