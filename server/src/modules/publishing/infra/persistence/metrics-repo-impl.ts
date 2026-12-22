import type { Database, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { MetricsRepo } from "@/modules/publishing/domain/port/metrics-repo";
import type { MetricsRow } from "@/modules/publishing/domain/valueobject/metrics-row";

export class MetricsRepoImpl implements MetricsRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async add(metrics: MetricsRow): Promise<void> {
    const postId: string = metrics.mediaId ?? `pub:${metrics.publicationId}`;
    const bucket: number = Math.floor(metrics.at / 3_600_000);
    const statements: { sql: string; params: SqlValue[] }[] = [];
    if (metrics.mediaId) {
      statements.push({
        sql: `INSERT INTO social_posts (persona_id, platform, post_id, publication_id, first_seen_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (persona_id, platform, post_id) DO UPDATE SET
            publication_id = COALESCE(social_posts.publication_id, excluded.publication_id),
            last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at)`,
        params: [this.personaId, metrics.platform, metrics.mediaId, metrics.publicationId, metrics.at, metrics.at],
      });
    }
    statements.push({
      sql: `INSERT INTO social_post_metrics (
        persona_id, platform, post_id, bucket, source, at, publication_id,
        reach, likes, comments, saved, shares, views, reactions, extra, error
      ) VALUES (?, ?, ?, ?, 'insights_job', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
      ON CONFLICT (persona_id, platform, post_id, bucket, source) DO UPDATE SET
        at = excluded.at,
        publication_id = excluded.publication_id,
        reach = excluded.reach,
        likes = excluded.likes,
        comments = excluded.comments,
        saved = excluded.saved,
        shares = excluded.shares,
        views = excluded.views,
        error = excluded.error`,
      params: [
        this.personaId,
        metrics.platform,
        postId,
        bucket,
        metrics.at,
        metrics.publicationId,
        metrics.reach,
        metrics.likes,
        metrics.comments,
        metrics.saved,
        metrics.shares,
        metrics.views,
        metrics.error,
      ],
    });
    await this.db.batch(statements);
  }
  async list(): Promise<MetricsRow[]> {
    return (
      await this.db.all(
        `SELECT publication_id, platform, at, post_id, reach, likes, comments, saved, shares, views, error
         FROM social_post_metrics
         WHERE persona_id = ? AND source = 'insights_job'
         ORDER BY publication_id, at, platform, post_id`,
        this.personaId,
      )
    ).map((row) => {
      const postId: string = row.post_id as string;
      return {
        publicationId: row.publication_id as string,
        platform: String(row.platform),
        at: row.at as number,
        mediaId: postId.startsWith("pub:") ? null : postId,
        reach: (row.reach as number | null) ?? null,
        likes: (row.likes as number | null) ?? null,
        comments: (row.comments as number | null) ?? null,
        saved: (row.saved as number | null) ?? null,
        shares: (row.shares as number | null) ?? null,
        views: (row.views as number | null) ?? null,
        error: (row.error as string | null) ?? null,
      };
    });
  }
}
