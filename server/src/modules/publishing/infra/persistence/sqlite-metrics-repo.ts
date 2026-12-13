import type { Sql } from "../../../shared/infra/persistence/sqlite";
import type { MetricsRepo } from "../../domain/port/metrics-repo";
import type { MetricsRow } from "../../domain/valueobject/metrics-row";

export class SqliteMetricsRepo implements MetricsRepo {
  constructor(private db: Sql) {}
  async add(m: MetricsRow): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO post_metrics (publication_id, at, media_id, reach, likes, comments, saved, shares, views, error)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, m.publicationId, m.at, m.mediaId, m.reach, m.likes, m.comments, m.saved, m.shares, m.views, m.error);
  }
  async list(): Promise<MetricsRow[]> {
    return (await this.db.all("SELECT * FROM post_metrics ORDER BY publication_id, at")).map((r) => ({
      publicationId: r.publication_id as string,
      at: r.at as number,
      mediaId: (r.media_id as string | null) ?? null,
      reach: (r.reach as number | null) ?? null,
      likes: (r.likes as number | null) ?? null,
      comments: (r.comments as number | null) ?? null,
      saved: (r.saved as number | null) ?? null,
      shares: (r.shares as number | null) ?? null,
      views: (r.views as number | null) ?? null,
      error: (r.error as string | null) ?? null,
    }));
  }
}
