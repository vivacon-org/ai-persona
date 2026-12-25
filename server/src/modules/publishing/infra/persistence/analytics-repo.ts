import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { idList, IN_LIST } from "@/modules/shared/infra/persistence/sql-helpers";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type {
  AnalyticsCounts,
  AnalyticsPost,
  AnalyticsReading,
} from "@/modules/publishing/domain/valueobject/analytics-post";

const METRIC_COLUMNS: readonly (keyof AnalyticsCounts)[] = [
  "reach",
  "likes",
  "comments",
  "saved",
  "shares",
  "views",
  "reactions",
];

export class AnalyticsRepo {
  constructor(
    private database: Database,
    private personaId: string,
  ) {}

  async record(
    platform: Platform,
    posts: AnalyticsPost[],
    now: number,
    mode: "merge" | "replace" = "merge",
  ): Promise<void> {
    const bucket: number = Math.floor(now / 3_600_000);
    const statements: { sql: string; params: SqlValue[] }[] = [];
    // Replace only the provider cache in the same transaction as the fresh rows.
    // Studio owns linked posts. Metrics are retained separately for chart history.
    if (mode === "replace") {
      statements.push({
        sql: "DELETE FROM social_posts WHERE persona_id = ? AND platform = ? AND publication_id IS NULL",
        params: [this.personaId, platform],
      });
    }
    for (const post of posts) {
      statements.push({
        sql: `INSERT INTO social_posts (persona_id, platform, post_id, publication_id, permalink, title, thumbnail_url, published_at, first_seen_at, last_seen_at)
          VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (persona_id, platform, post_id) DO UPDATE SET
            permalink = COALESCE(excluded.permalink, social_posts.permalink),
            title = COALESCE(excluded.title, social_posts.title),
            thumbnail_url = COALESCE(excluded.thumbnail_url, social_posts.thumbnail_url),
            published_at = COALESCE(excluded.published_at, social_posts.published_at),
            last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at)`,
        params: [
          this.personaId,
          platform,
          post.id,
          post.url,
          post.title || null,
          post.thumbnail,
          post.publishedAt,
          now,
          now,
        ],
      });
      if (Object.keys(post.counts).length > 0) {
        statements.push({
          sql: `INSERT INTO social_post_metrics (
            persona_id, platform, post_id, bucket, source, at, publication_id,
            reach, likes, comments, saved, shares, views, reactions, extra, error
          ) VALUES (
            ?, ?, ?, ?, 'analytics', ?,
            (SELECT publication_id FROM social_posts WHERE persona_id = ? AND platform = ? AND post_id = ?),
            ?, ?, ?, ?, ?, ?, ?, NULL, NULL
          )
          ON CONFLICT (persona_id, platform, post_id, bucket, source) DO UPDATE SET
            at = excluded.at,
            publication_id = COALESCE(excluded.publication_id, social_post_metrics.publication_id),
            reach = COALESCE(excluded.reach, social_post_metrics.reach),
            likes = COALESCE(excluded.likes, social_post_metrics.likes),
            comments = COALESCE(excluded.comments, social_post_metrics.comments),
            saved = COALESCE(excluded.saved, social_post_metrics.saved),
            shares = COALESCE(excluded.shares, social_post_metrics.shares),
            views = COALESCE(excluded.views, social_post_metrics.views),
            reactions = COALESCE(excluded.reactions, social_post_metrics.reactions)
          WHERE excluded.at >= social_post_metrics.at`,
          params: [
            this.personaId,
            platform,
            post.id,
            bucket,
            now,
            this.personaId,
            platform,
            post.id,
            post.counts.reach ?? null,
            post.counts.likes ?? null,
            post.counts.comments ?? null,
            post.counts.saved ?? null,
            post.counts.shares ?? null,
            post.counts.views ?? null,
            post.counts.reactions ?? null,
          ],
        });
      }
    }
    if (statements.length) await this.database.batch(statements);
  }

  async history(platform: Platform, ids: string[], since: number): Promise<Map<string, AnalyticsReading[]>> {
    const history: Map<string, AnalyticsReading[]> = new Map();
    if (!ids.length) return history;
    const rows: SqlRow[] = await this.database.all(
      `SELECT post_id, at, reach, likes, comments, saved, shares, views, reactions FROM social_post_metrics
       WHERE persona_id = ? AND platform = ? AND post_id IN ${IN_LIST}
         AND ((source = 'analytics' AND at >= ?) OR (source = 'insights_job' AND error IS NULL))
       ORDER BY at, post_id, source`,
      this.personaId,
      platform,
      idList(ids),
      since,
    );
    for (const row of rows) {
      const counts: AnalyticsCounts = {};
      for (const metric of METRIC_COLUMNS) {
        const value: SqlValue | undefined = row[metric];
        if (typeof value === "number") counts[metric] = value;
      }
      if (!Object.keys(counts).length) continue;
      const id: string = String(row.post_id);
      const readings: AnalyticsReading[] = history.get(id) ?? [];
      readings.push({ at: Number(row.at), counts });
      history.set(id, readings);
    }
    return history;
  }

  async listPage(
    platform: Platform,
    limit: number,
    offset: number,
  ): Promise<{ posts: AnalyticsPost[]; nextOffset: number | null }> {
    const rows: SqlRow[] = await this.database.all(
      `SELECT post_id, permalink, title, thumbnail_url, published_at, first_seen_at
       FROM social_posts
       WHERE persona_id = ? AND platform = ?
       ORDER BY COALESCE(published_at, first_seen_at) DESC, post_id
       LIMIT ? OFFSET ?`,
      this.personaId,
      platform,
      limit + 1,
      offset,
    );
    const hasMore: boolean = rows.length > limit;
    const slice: SqlRow[] = hasMore ? rows.slice(0, limit) : rows;
    if (!slice.length) return { posts: [], nextOffset: null };
    const posts: AnalyticsPost[] = slice.map((row) => {
      return {
        id: String(row.post_id),
        title: String(row.title ?? ""),
        publishedAt: (row.published_at as number | null) ?? null,
        url: (row.permalink as string | null) ?? null,
        thumbnail: (row.thumbnail_url as string | null) ?? null,
        counts: {},
      };
    });
    return { posts, nextOffset: hasMore ? offset + limit : null };
  }

  async prune(before: number): Promise<void> {
    await this.database.run(
      "DELETE FROM social_post_metrics WHERE persona_id = ? AND source = 'analytics' AND at < ?",
      this.personaId,
      before,
    );
  }
}
