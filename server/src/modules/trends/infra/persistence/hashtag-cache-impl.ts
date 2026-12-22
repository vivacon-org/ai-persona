import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { HashtagCache } from "@/modules/trends/domain/port/hashtag-cache";

/** Instagram allows 30 different hashtags per 7 days per account (so per persona); known ids are reused for free. */
export class HashtagCacheImpl implements HashtagCache {
  static readonly weeklyLimit: 30 = 30;
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async id(name: string): Promise<string | null> {
    return (
      ((
        await this.db.get(
          "SELECT external_id FROM hashtag_quota WHERE persona_id = ? AND platform = 'instagram' AND name = ?",
          this.personaId,
          name,
        )
      )?.external_id as string | undefined) ?? null
    );
  }
  async usedSince(since: number): Promise<number> {
    return Number(
      (
        await this.db.get(
          `SELECT COUNT(*) AS n FROM hashtag_quota
           WHERE persona_id = ? AND platform = 'instagram' AND MAX(created_at, COALESCE(used_at, 0)) >= ?`,
          this.personaId,
          since,
        )
      )?.n ?? 0,
    );
  }
  async window(since: number, week: number): Promise<{ name: string; lastUsedAt: number; freeAt: number }[]> {
    return (
      await this.db.all(
        `SELECT name, MAX(created_at, COALESCE(used_at, 0)) AS last FROM hashtag_quota
      WHERE persona_id = ? AND platform = 'instagram' AND MAX(created_at, COALESCE(used_at, 0)) >= ? ORDER BY last, name`,
        this.personaId,
        since,
      )
    ).map((row) => ({ name: row.name as string, lastUsedAt: row.last as number, freeAt: (row.last as number) + week }));
  }
  async save(name: string, externalId: string, at: number): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO hashtag_quota (persona_id, platform, name, external_id, created_at, used_at)
       VALUES (?,'instagram',?,?,?,?)`,
      this.personaId,
      name,
      externalId,
      at,
      at,
    );
  }
  async markUsed(name: string, at: number): Promise<void> {
    await this.db.run(
      "UPDATE hashtag_quota SET used_at = ? WHERE persona_id = ? AND platform = 'instagram' AND name = ?",
      at,
      this.personaId,
      name,
    );
  }
}
