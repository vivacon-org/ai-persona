import type { Database } from "../../../shared/infra/persistence/model/database";
import type { MetricsRepo } from "../../domain/port/metrics-repo";
import type { MetricsRow } from "../../domain/valueobject/metrics-row";

export class SqliteMetricsRepo implements MetricsRepo {
  constructor(private db: Database) {}
  async add(metrics: MetricsRow): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO post_metrics (publication_id, at, media_id, reach, likes, comments, saved, shares, views, error)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
      metrics.publicationId,
      metrics.at,
      metrics.mediaId,
      metrics.reach,
      metrics.likes,
      metrics.comments,
      metrics.saved,
      metrics.shares,
      metrics.views,
      metrics.error,
    );
  }
  async list(): Promise<MetricsRow[]> {
    return (await this.db.all("SELECT * FROM post_metrics ORDER BY publication_id, at")).map((row) => ({
      publicationId: row.publication_id as string,
      at: row.at as number,
      mediaId: (row.media_id as string | null) ?? null,
      reach: (row.reach as number | null) ?? null,
      likes: (row.likes as number | null) ?? null,
      comments: (row.comments as number | null) ?? null,
      saved: (row.saved as number | null) ?? null,
      shares: (row.shares as number | null) ?? null,
      views: (row.views as number | null) ?? null,
      error: (row.error as string | null) ?? null,
    }));
  }
}
