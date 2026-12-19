import type { Database, SqlRow, SqlValue } from "../../../shared/infra/persistence/model/database";
import type {
  AnalyticsCounts,
  AnalyticsPlatform,
  AnalyticsPost,
  AnalyticsReading,
} from "../../domain/valueobject/analytics-post";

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
  constructor(private database: Database) {}

  async record(platform: AnalyticsPlatform, posts: AnalyticsPost[], now: number): Promise<void> {
    const bucket: number = Math.floor(now / 3_600_000);
    const statements: { sql: string; params: SqlValue[] }[] = [];
    for (const post of posts) {
      statements.push({
        sql: `INSERT INTO social_posts (platform, post_id, publication_id, permalink, title, thumbnail_url, published_at, first_seen_at, last_seen_at)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (platform, post_id) DO UPDATE SET
            permalink = COALESCE(excluded.permalink, social_posts.permalink),
            title = COALESCE(excluded.title, social_posts.title),
            thumbnail_url = COALESCE(excluded.thumbnail_url, social_posts.thumbnail_url),
            published_at = COALESCE(excluded.published_at, social_posts.published_at),
            last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at)`,
        params: [platform, post.id, post.url, post.title || null, post.thumbnail, post.publishedAt, now, now],
      });
      if (Object.keys(post.counts).length > 0) {
        statements.push({
          sql: `INSERT INTO social_post_metrics (
            platform, post_id, bucket, source, at, publication_id,
            reach, likes, comments, saved, shares, views, reactions, extra, error
          ) VALUES (
            ?, ?, ?, 'analytics', ?,
            (SELECT publication_id FROM social_posts WHERE platform = ? AND post_id = ?),
            ?, ?, ?, ?, ?, ?, ?, NULL, NULL
          )
          ON CONFLICT (platform, post_id, bucket, source) DO UPDATE SET
            at = excluded.at,
            publication_id = COALESCE(excluded.publication_id, social_post_metrics.publication_id),
            reach = excluded.reach,
            likes = excluded.likes,
            comments = excluded.comments,
            saved = excluded.saved,
            shares = excluded.shares,
            views = excluded.views,
            reactions = excluded.reactions
          WHERE excluded.at >= social_post_metrics.at`,
          params: [
            platform,
            post.id,
            bucket,
            now,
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

  async history(platform: AnalyticsPlatform, ids: string[], since: number): Promise<Map<string, AnalyticsReading[]>> {
    const history: Map<string, AnalyticsReading[]> = new Map();
    if (!ids.length) return history;
    const placeholders: string = ids.map(() => "?").join(",");
    const rows: SqlRow[] = await this.database.all(
      `SELECT post_id, at, reach, likes, comments, saved, shares, views, reactions FROM social_post_metrics
       WHERE platform = ? AND post_id IN (${placeholders})
         AND ((source = 'analytics' AND at >= ?) OR (source = 'insights_job' AND error IS NULL))
       ORDER BY at, post_id, source`,
      platform,
      ...ids,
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
    platform: AnalyticsPlatform,
    since: number,
    limit: number,
    offset: number,
  ): Promise<{ posts: (AnalyticsPost & { history: AnalyticsReading[] })[]; nextOffset: number | null }> {
    const rows: SqlRow[] = await this.database.all(
      `SELECT post_id, permalink, title, thumbnail_url, published_at, first_seen_at
       FROM social_posts
       WHERE platform = ?
       ORDER BY COALESCE(published_at, first_seen_at) DESC, post_id
       LIMIT ? OFFSET ?`,
      platform,
      limit + 1,
      offset,
    );
    const hasMore: boolean = rows.length > limit;
    const slice: SqlRow[] = hasMore ? rows.slice(0, limit) : rows;
    if (!slice.length) return { posts: [], nextOffset: null };
    const ids: string[] = slice.map((row) => String(row.post_id));
    const historyMap: Map<string, AnalyticsReading[]> = await this.history(platform, ids, since);
    const posts: (AnalyticsPost & { history: AnalyticsReading[] })[] = slice.map((row) => {
      const id: string = String(row.post_id);
      const byTime: Map<number, AnalyticsCounts> = new Map();
      for (const reading of historyMap.get(id) ?? []) {
        byTime.set(reading.at, { ...byTime.get(reading.at), ...reading.counts });
      }
      const history: AnalyticsReading[] = Array.from(byTime, ([at, counts]) => ({ at, counts })).sort(
        (a, b) => a.at - b.at,
      );
      const latestCounts: AnalyticsCounts = history.at(-1)?.counts ?? {};
      return {
        id,
        title: String(row.title ?? ""),
        publishedAt: (row.published_at as number | null) ?? null,
        url: (row.permalink as string | null) ?? null,
        thumbnail: (row.thumbnail_url as string | null) ?? null,
        counts: latestCounts,
        history,
      };
    });
    return { posts, nextOffset: hasMore ? offset + limit : null };
  }

  async prune(before: number): Promise<void> {
    await this.database.run("DELETE FROM social_post_metrics WHERE source = 'analytics' AND at < ?", before);
  }
}
