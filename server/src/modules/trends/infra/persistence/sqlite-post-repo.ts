import type { MediaItem, MediaType } from "../../../shared/domain/valueobject/media-item";
import { placeholders, type Sql, type SqlRow, type SqlValue } from "../../../shared/infra/persistence/sqlite";
import type { Post } from "../../domain/entity/post";
import type { PostRepo } from "../../domain/port/post-repo";
import type { PostStatus } from "../../domain/valueobject/post-status";
import type { Snapshot } from "../../domain/valueobject/snapshot";
import { RATE_GAP_MS } from "../../domain/service/scoring";

const UPDATE_POST_FIELDS = `ON CONFLICT(id) DO UPDATE SET
  username=excluded.username, permalink=excluded.permalink, media_type=excluded.media_type, product_type=excluded.product_type,
  caption=excluded.caption, likes=excluded.likes, comments=excluded.comments, last_seen_at=excluded.last_seen_at,`;
const INSERT_SNAPSHOT = "INSERT OR REPLACE INTO snapshots VALUES (?,?,?,?)";
const TRIM_SNAPSHOTS = `DELETE FROM snapshots WHERE post_id = ? AND at < (SELECT MAX(at) FROM snapshots WHERE post_id = ?
  AND at <= (SELECT MAX(at) FROM snapshots WHERE post_id = ?) - ?)`;
const FETCHED_POST_COLUMNS = [
  "id", "sourceId", "username", "permalink", "mediaType", "productType", "caption", "postedAt", "media",
  "likes", "comments", "firstSeenAt", "lastSeenAt", "status",
].map((field) => `json_extract(value, '$.${field}')`).join(", ");
const WRITE_FETCHED_POSTS = `INSERT INTO posts SELECT ${FETCHED_POST_COLUMNS} FROM json_each(?) WHERE true
  ${UPDATE_POST_FIELDS} media=CASE WHEN excluded.media = '[]' THEN posts.media ELSE excluded.media END
  WHERE excluded.last_seen_at >= posts.last_seen_at`;
const WRITE_FETCHED_SNAPSHOTS = `INSERT OR REPLACE INTO snapshots
  SELECT json_extract(value, '$.id'), json_extract(value, '$.lastSeenAt'), json_extract(value, '$.likes'), json_extract(value, '$.comments')
  FROM json_each(?)`;
const TRIM_FETCHED_SNAPSHOTS = `DELETE FROM snapshots WHERE post_id IN (SELECT value FROM json_each(?))
  AND at < (SELECT MAX(older.at) FROM snapshots older WHERE older.post_id = snapshots.post_id
    AND older.at <= (SELECT MAX(newest.at) FROM snapshots newest WHERE newest.post_id = snapshots.post_id) - ?)`;

function postParams(post: Post): SqlValue[] {
  return [post.id, post.sourceId, post.username, post.permalink, post.mediaType, post.productType, post.caption, post.postedAt,
    JSON.stringify(post.media), post.likes, post.comments, post.firstSeenAt, post.lastSeenAt, post.status];
}

export class SqlitePostRepo implements PostRepo {
  constructor(private db: Sql) {}
  async find(id: string): Promise<Post | null> {
    const row = await this.db.get("SELECT * FROM posts WHERE id = ?", id);
    return row ? toPost(row) : null;
  }
  async findMany(ids: string[]): Promise<Map<string, Post>> {
    const out = new Map<string, Post>();
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      const rows = await this.db.all(`SELECT * FROM posts WHERE id IN (${placeholders(chunk.length)})`, ...chunk);
      for (const row of rows) out.set(row.id as string, toPost(row));
    }
    return out;
  }
  async listSince(since: number): Promise<Post[]> {
    return (await this.db.all("SELECT * FROM posts WHERE first_seen_at >= ? ORDER BY id", since)).map(toPost);
  }
  private saveStmt(post: Post): { sql: string; params: SqlValue[] } {
    return { sql: `INSERT INTO posts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ${UPDATE_POST_FIELDS} media=excluded.media, status=excluded.status`,
      params: postParams(post) };
  }
  async save(post: Post): Promise<void> {
    const statement = this.saveStmt(post);
    await this.db.run(statement.sql, ...statement.params);
  }
  async saveMany(posts: Post[]): Promise<void> {
    await this.db.batch(posts.map((post) => this.saveStmt(post)));
  }
  async recordFetchedPosts(posts: Post[]): Promise<number> {
    if (!posts.length) return 0;
    const ids = [...new Set(posts.map((post) => post.id))];
    const idsJson = JSON.stringify(ids);
    const existing = await this.db.get("SELECT COUNT(*) AS count FROM posts WHERE id IN (SELECT value FROM json_each(?))", idsJson);
    const pageJson = JSON.stringify(posts);
    await this.db.batch([
      { sql: WRITE_FETCHED_POSTS, params: [pageJson] },
      { sql: WRITE_FETCHED_SNAPSHOTS, params: [pageJson] },
      { sql: TRIM_FETCHED_SNAPSHOTS, params: [idsJson, RATE_GAP_MS] },
    ]);
    return ids.length - Number(existing?.count ?? 0);
  }
  private snapshotStmts(snapshot: Snapshot): { sql: string; params: SqlValue[] }[] {
    return [
      { sql: INSERT_SNAPSHOT, params: [snapshot.postId, snapshot.at, snapshot.likes, snapshot.comments] },
      { sql: TRIM_SNAPSHOTS, params: [snapshot.postId, snapshot.postId, snapshot.postId, RATE_GAP_MS] },
    ];
  }
  async addSnapshot(snapshot: Snapshot): Promise<void> {
    await this.db.batch(this.snapshotStmts(snapshot));
  }
  async addSnapshots(snaps: Snapshot[]): Promise<void> {
    await this.db.batch(snaps.flatMap((snapshot) => this.snapshotStmts(snapshot)));
  }
  async snapshotsSince(since: number): Promise<Map<string, Snapshot[]>> {
    const out = new Map<string, Snapshot[]>();
    const rows = await this.db.all(
      "SELECT s.* FROM snapshots s JOIN posts p ON p.id = s.post_id WHERE p.first_seen_at >= ? ORDER BY s.post_id, s.at", since);
    for (const row of rows) {
      const postId = row.post_id as string;
      const list = out.get(postId) ?? [];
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
    const where = `(posted_at < ? AND status != 'picked') OR (status = 'new' AND source_id NOT IN (SELECT id FROM sources))`;
    const count = Number((await this.db.get(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`, olderThan))?.n ?? 0);
    if (count) {
      await this.db.run(`DELETE FROM snapshots WHERE post_id IN (SELECT id FROM posts WHERE ${where})`, olderThan);
      await this.db.run(`DELETE FROM posts WHERE ${where}`, olderThan);
    }
    return count;
  }
  async clearNew(sourceId?: string): Promise<number> {
    const where = sourceId ? "status = 'new' AND source_id = ?" : "status = 'new'";
    const args = sourceId ? [sourceId] : [];
    const count = Number((await this.db.get(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`, ...args))?.n ?? 0);
    await this.db.run(`DELETE FROM snapshots WHERE post_id IN (SELECT id FROM posts WHERE ${where})`, ...args);
    await this.db.run(`DELETE FROM posts WHERE ${where}`, ...args);
    return count;
  }
}

const toPost = (row: SqlRow): Post => ({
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
