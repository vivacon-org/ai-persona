import type { Database, SqlRow, SqlValue } from "../../../shared/infra/persistence/model/database";
import type {
  DashboardCounts,
  DashboardPlatform,
  DashboardPost,
  DashboardReading,
} from "../../domain/valueobject/dashboard-post";

export class DashboardSnapshotsRepo {
  constructor(private database: Database) {}

  async record(platform: DashboardPlatform, posts: DashboardPost[], now: number): Promise<void> {
    const sql: string = `INSERT INTO post_dashboard_snapshots (platform, post_id, bucket, at, counts) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (platform, post_id, bucket) DO UPDATE SET at = excluded.at, counts = excluded.counts
      WHERE excluded.at >= post_dashboard_snapshots.at`;
    const statements: { sql: string; params: SqlValue[] }[] = posts
      .filter((post) => Object.keys(post.counts).length > 0)
      .map((post) => ({
        sql,
        params: [platform, post.id, Math.floor(now / 3_600_000), now, JSON.stringify(post.counts)],
      }));
    if (statements.length) await this.database.batch(statements);
  }

  async history(platform: DashboardPlatform, ids: string[], since: number): Promise<Map<string, DashboardReading[]>> {
    const history: Map<string, DashboardReading[]> = new Map();
    if (!ids.length) return history;
    const placeholders: string = ids.map(() => "?").join(",");
    const rows: SqlRow[] = await this.database.all(
      `SELECT post_id, at, counts FROM post_dashboard_snapshots
       WHERE platform = ? AND post_id IN (${placeholders}) AND at >= ? ORDER BY at, post_id`,
      platform,
      ...ids,
      since,
    );
    for (const row of rows) {
      const id: string = String(row.post_id);
      const readings: DashboardReading[] = history.get(id) ?? [];
      readings.push({ at: Number(row.at), counts: JSON.parse(String(row.counts)) });
      history.set(id, readings);
    }
    if (platform === "instagram") {
      const prior: SqlRow[] = await this.database.all(
        `SELECT media_id, at, reach, likes, comments, saved, shares, views FROM post_metrics
         WHERE media_id IN (${placeholders}) AND error IS NULL ORDER BY at, publication_id`,
        ...ids,
      );
      for (const row of prior) {
        const counts: DashboardCounts = {};
        for (const metric of ["reach", "likes", "comments", "saved", "shares", "views"] as const) {
          const value: SqlValue | undefined = row[metric];
          if (typeof value === "number") counts[metric] = value;
        }
        if (!Object.keys(counts).length) continue;
        const id: string = String(row.media_id);
        const readings: DashboardReading[] = history.get(id) ?? [];
        readings.push({ at: Number(row.at), counts });
        history.set(id, readings);
      }
    }
    return history;
  }

  async prune(before: number): Promise<void> {
    await this.database.run("DELETE FROM post_dashboard_snapshots WHERE at < ?", before);
  }
}
