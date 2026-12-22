import type { MediaItem, MediaType } from "@/modules/shared/domain/valueobject/media-item";
import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { placeholders } from "@/modules/shared/infra/persistence/sql-helpers";
import type { Post } from "@/modules/trends/domain/entity/post";
import type { PostRepo } from "@/modules/trends/domain/port/post-repo";
import type { PostStatus } from "@/modules/trends/domain/valueobject/post-status";
import type { Snapshot } from "@/modules/trends/domain/valueobject/snapshot";
import { RATE_GAP_MS } from "@/modules/trends/domain/service/scoring";

const POST_COLUMNS: string =
  "id, source_id, username, permalink, media_type, product_type, caption, posted_at, media, likes, comments, first_seen_at, last_seen_at, status";

const UPDATE_POST_FIELDS = `ON CONFLICT(tenant_id, id) DO UPDATE SET
  username=excluded.username, permalink=excluded.permalink, media_type=excluded.media_type, product_type=excluded.product_type,
  caption=excluded.caption, likes=excluded.likes, comments=excluded.comments, last_seen_at=excluded.last_seen_at,`;
const INSERT_SNAPSHOT =
  "INSERT OR REPLACE INTO trend_post_snapshots (tenant_id, post_id, at, likes, comments) VALUES (?,?,?,?,?)";
/** Parameters: tenant, post, tenant, post, tenant, post, gap. */
const TRIM_SNAPSHOTS = `DELETE FROM trend_post_snapshots WHERE tenant_id = ? AND post_id = ? AND at < (
  SELECT MAX(at) FROM trend_post_snapshots WHERE tenant_id = ? AND post_id = ?
  AND at <= (SELECT MAX(at) FROM trend_post_snapshots WHERE tenant_id = ? AND post_id = ?) - ?)`;
const FETCHED_POST_COLUMNS: string = [
  "id",
  "sourceId",
  "username",
  "permalink",
  "mediaType",
  "productType",
  "caption",
  "postedAt",
  "media",
  "likes",
  "comments",
  "firstSeenAt",
  "lastSeenAt",
  "status",
]
  .map((field) => `json_extract(value, '$.${field}')`)
  .join(", ");
/** Parameters: tenant, page JSON. */
const WRITE_FETCHED_POSTS: string = `INSERT INTO trend_posts (tenant_id, ${POST_COLUMNS})
  SELECT ?, ${FETCHED_POST_COLUMNS} FROM json_each(?) WHERE true
  ${UPDATE_POST_FIELDS} media=CASE WHEN excluded.media = '[]' THEN trend_posts.media ELSE excluded.media END
  WHERE excluded.last_seen_at >= trend_posts.last_seen_at`;
/** Parameters: tenant, page JSON. */
const WRITE_FETCHED_SNAPSHOTS = `INSERT OR REPLACE INTO trend_post_snapshots (tenant_id, post_id, at, likes, comments)
  SELECT ?, json_extract(value, '$.id'), json_extract(value, '$.lastSeenAt'), json_extract(value, '$.likes'), json_extract(value, '$.comments')
  FROM json_each(?)`;
/** Parameters: tenant, ids JSON, gap. */
const TRIM_FETCHED_SNAPSHOTS = `DELETE FROM trend_post_snapshots WHERE tenant_id = ? AND post_id IN (SELECT value FROM json_each(?))
  AND at < (SELECT MAX(older.at) FROM trend_post_snapshots older
    WHERE older.tenant_id = trend_post_snapshots.tenant_id AND older.post_id = trend_post_snapshots.post_id
    AND older.at <= (SELECT MAX(newest.at) FROM trend_post_snapshots newest
      WHERE newest.tenant_id = trend_post_snapshots.tenant_id AND newest.post_id = trend_post_snapshots.post_id) - ?)`;

function postParams(post: Post): SqlValue[] {
  return [
    post.id,
    post.sourceId,
    post.username,
    post.permalink,
    post.mediaType,
    post.productType,
    post.caption,
    post.postedAt,
    JSON.stringify(post.media),
    post.likes,
    post.comments,
    post.firstSeenAt,
    post.lastSeenAt,
    post.status,
  ];
}

export class PostRepoImpl implements PostRepo {
  constructor(
    private db: Database,
    private tenantId: string,
  ) {}
  async find(id: string): Promise<Post | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${POST_COLUMNS} FROM trend_posts WHERE tenant_id = ? AND id = ?`,
      this.tenantId,
      id,
    );
    return row ? toPost(row) : null;
  }
  async findMany(ids: string[]): Promise<Map<string, Post>> {
    const out: Map<string, Post> = new Map<string, Post>();
    const unique: string[] = [...new Set(ids)].filter(Boolean);
    for (let i: number = 0; i < unique.length; i += 900) {
      const chunk: string[] = unique.slice(i, i + 900);
      const rows: SqlRow[] = await this.db.all(
        `SELECT ${POST_COLUMNS} FROM trend_posts WHERE tenant_id = ? AND id IN (${placeholders(chunk.length)})`,
        this.tenantId,
        ...chunk,
      );
      for (const row of rows) out.set(row.id as string, toPost(row));
    }
    return out;
  }
  async listSince(since: number): Promise<Post[]> {
    return (
      await this.db.all(
        `SELECT ${POST_COLUMNS} FROM trend_posts WHERE tenant_id = ? AND first_seen_at >= ? ORDER BY id`,
        this.tenantId,
        since,
      )
    ).map(toPost);
  }
  private saveStmt(post: Post): { sql: string; params: SqlValue[] } {
    return {
      sql: `INSERT INTO trend_posts (tenant_id, ${POST_COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ${UPDATE_POST_FIELDS} media=excluded.media, status=excluded.status`,
      params: [this.tenantId, ...postParams(post)],
    };
  }
  async save(post: Post): Promise<void> {
    const statement: { sql: string; params: SqlValue[] } = this.saveStmt(post);
    await this.db.run(statement.sql, ...statement.params);
  }
  async saveMany(posts: Post[]): Promise<void> {
    await this.db.batch(posts.map((post) => this.saveStmt(post)));
  }
  async recordFetchedPosts(posts: Post[]): Promise<number> {
    if (!posts.length) return 0;
    const ids: string[] = [...new Set(posts.map((post) => post.id))];
    const idsJson: string = JSON.stringify(ids);
    const existing: SqlRow | undefined = await this.db.get(
      "SELECT COUNT(*) AS count FROM trend_posts WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))",
      this.tenantId,
      idsJson,
    );
    const pageJson: string = JSON.stringify(posts);
    await this.db.batch([
      { sql: WRITE_FETCHED_POSTS, params: [this.tenantId, pageJson] },
      { sql: WRITE_FETCHED_SNAPSHOTS, params: [this.tenantId, pageJson] },
      { sql: TRIM_FETCHED_SNAPSHOTS, params: [this.tenantId, idsJson, RATE_GAP_MS] },
    ]);
    return ids.length - Number(existing?.count ?? 0);
  }
  private snapshotStmts(snapshot: Snapshot): { sql: string; params: SqlValue[] }[] {
    const tenant: string = this.tenantId;
    return [
      { sql: INSERT_SNAPSHOT, params: [tenant, snapshot.postId, snapshot.at, snapshot.likes, snapshot.comments] },
      {
        sql: TRIM_SNAPSHOTS,
        params: [tenant, snapshot.postId, tenant, snapshot.postId, tenant, snapshot.postId, RATE_GAP_MS],
      },
    ];
  }
  async addSnapshot(snapshot: Snapshot): Promise<void> {
    await this.db.batch(this.snapshotStmts(snapshot));
  }
  async addSnapshots(snaps: Snapshot[]): Promise<void> {
    await this.db.batch(snaps.flatMap((snapshot) => this.snapshotStmts(snapshot)));
  }
  async snapshotsSince(since: number): Promise<Map<string, Snapshot[]>> {
    const out: Map<string, Snapshot[]> = new Map<string, Snapshot[]>();
    const rows: SqlRow[] = await this.db.all(
      `SELECT s.post_id, s.at, s.likes, s.comments FROM trend_post_snapshots s
       JOIN trend_posts p ON p.tenant_id = s.tenant_id AND p.id = s.post_id
       WHERE p.tenant_id = ? AND p.first_seen_at >= ? ORDER BY s.post_id, s.at`,
      this.tenantId,
      since,
    );
    for (const row of rows) {
      const postId: string = row.post_id as string;
      const list: Snapshot[] = out.get(postId) ?? [];
      list.push({
        postId,
        at: row.at as number,
        likes: (row.likes as number | null) ?? null,
        comments: row.comments as number,
      });
      out.set(postId, list);
    }
    return out;
  }
  async prune(olderThan: number): Promise<number> {
    // Parameters: tenant, olderThan, tenant.
    const where = `tenant_id = ? AND ((posted_at < ? AND status != 'picked')
      OR (status = 'new' AND source_id NOT IN (SELECT id FROM trend_sources WHERE tenant_id = ?)))`;
    const params: SqlValue[] = [this.tenantId, olderThan, this.tenantId];
    const count: number = Number(
      (await this.db.get(`SELECT COUNT(*) AS n FROM trend_posts WHERE ${where}`, ...params))?.n ?? 0,
    );
    if (count) {
      await this.db.batch([
        {
          sql: `DELETE FROM trend_post_snapshots WHERE tenant_id = ? AND post_id IN (SELECT id FROM trend_posts WHERE ${where})`,
          params: [this.tenantId, ...params],
        },
        { sql: `DELETE FROM trend_posts WHERE ${where}`, params },
      ]);
    }
    return count;
  }
  async clearNew(sourceId?: string): Promise<number> {
    const where: string = sourceId
      ? "tenant_id = ? AND status = 'new' AND source_id = ?"
      : "tenant_id = ? AND status = 'new'";
    const args: string[] = sourceId ? [this.tenantId, sourceId] : [this.tenantId];
    const count: number = Number(
      (await this.db.get(`SELECT COUNT(*) AS n FROM trend_posts WHERE ${where}`, ...args))?.n ?? 0,
    );
    await this.db.batch([
      {
        sql: `DELETE FROM trend_post_snapshots WHERE tenant_id = ? AND post_id IN (SELECT id FROM trend_posts WHERE ${where})`,
        params: [this.tenantId, ...args],
      },
      { sql: `DELETE FROM trend_posts WHERE ${where}`, params: args },
    ]);
    return count;
  }
}

const toPost: (row: SqlRow) => Post = (row: SqlRow): Post => ({
  id: row.id as string,
  sourceId: row.source_id as string,
  username: (row.username as string | null) ?? null,
  permalink: row.permalink as string,
  mediaType: row.media_type as MediaType,
  productType: (row.product_type as string | null) ?? null,
  caption: row.caption as string,
  postedAt: row.posted_at as number,
  media: JSON.parse(row.media as string) as MediaItem[],
  likes: (row.likes as number | null) ?? null,
  comments: row.comments as number,
  firstSeenAt: row.first_seen_at as number,
  lastSeenAt: row.last_seen_at as number,
  status: row.status as `${PostStatus}`,
});
