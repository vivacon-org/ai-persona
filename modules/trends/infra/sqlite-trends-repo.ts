import { placeholders, type Sql } from "../../shared/infra/sqlite";
import type { Post, PostRepo, Snapshot } from "../domain/post";
import { RATE_GAP_MS } from "../domain/scoring";
import type { Source, SourceRepo } from "../domain/source";
import type { SourceStatsRepo } from "../domain/source-stats-repo";

type Row = Record<string, any>;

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

function postParams(post: Post): unknown[] {
  return [post.id, post.sourceId, post.username, post.permalink, post.mediaType, post.productType, post.caption, post.postedAt,
    JSON.stringify(post.media), post.likes, post.comments, post.firstSeenAt, post.lastSeenAt, post.status];
}

export class SqliteSourceRepo implements SourceRepo {
  constructor(private db: Sql) {}
  async list() {
    return (await this.db.all("SELECT * FROM sources ORDER BY kind, name") as Row[]).map(toSource);
  }
  async find(id: string) {
    const r = await this.db.get("SELECT * FROM sources WHERE id = ?", id) as Row | undefined;
    return r ? toSource(r) : null;
  }
  async save(s: Source) {
    await this.db.run(`INSERT INTO sources (id, kind, name, active, added_at, last_fetched_at, last_error, next_cursor) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET active=excluded.active, last_fetched_at=excluded.last_fetched_at, last_error=excluded.last_error,
        next_cursor=excluded.next_cursor`, s.id, s.kind, s.name, s.active ? 1 : 0, s.addedAt, s.lastFetchedAt, s.lastError, s.nextCursor ?? null);
  }
  async remove(id: string) {
    await this.db.run("DELETE FROM sources WHERE id = ?", id);
  }
  async clearCursors() {
    await this.db.run("UPDATE sources SET next_cursor = NULL WHERE next_cursor IS NOT NULL");
  }
}

const toSource = (r: Row): Source => ({
  id: r.id, kind: r.kind, name: r.name, active: !!r.active, addedAt: r.added_at, lastFetchedAt: r.last_fetched_at, lastError: r.last_error,
  nextCursor: r.next_cursor ?? null,
});

export class SqlitePostRepo implements PostRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT * FROM posts WHERE id = ?", id) as Row | undefined;
    return r ? toPost(r) : null;
  }
  async findMany(ids: string[]) {
    const out = new Map<string, Post>();
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      const rows = await this.db.all(`SELECT * FROM posts WHERE id IN (${placeholders(chunk.length)})`, ...chunk) as Row[];
      for (const r of rows) out.set(r.id, toPost(r));
    }
    return out;
  }
  async listSince(since: number) {
    return (await this.db.all("SELECT * FROM posts WHERE first_seen_at >= ? ORDER BY id", since) as Row[]).map(toPost);
  }
  private saveStmt(p: Post) {
    return { sql: `INSERT INTO posts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ${UPDATE_POST_FIELDS} media=excluded.media, status=excluded.status`,
      params: postParams(p) };
  }
  async save(p: Post) {
    const s = this.saveStmt(p);
    await this.db.run(s.sql, ...s.params);
  }
  async saveMany(posts: Post[]) {
    await this.db.batch(posts.map((p) => this.saveStmt(p)));
  }
  async recordFetchedPosts(posts: Post[]) {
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
  private snapshotStmts(s: Snapshot) {
    return [
      { sql: INSERT_SNAPSHOT, params: [s.postId, s.at, s.likes, s.comments] },
      { sql: TRIM_SNAPSHOTS, params: [s.postId, s.postId, s.postId, RATE_GAP_MS] },
    ];
  }
  async addSnapshot(s: Snapshot) {
    await this.db.batch(this.snapshotStmts(s));
  }
  async addSnapshots(snaps: Snapshot[]) {
    await this.db.batch(snaps.flatMap((s) => this.snapshotStmts(s)));
  }
  async snapshotsSince(since: number) {
    const out = new Map<string, Snapshot[]>();
    const rows = await this.db.all(
      "SELECT s.* FROM snapshots s JOIN posts p ON p.id = s.post_id WHERE p.first_seen_at >= ? ORDER BY s.post_id, s.at", since);
    for (const r of rows) {
      const list = out.get(r.post_id) ?? [];
      list.push({ postId: r.post_id, at: r.at, likes: r.likes, comments: r.comments });
      out.set(r.post_id, list);
    }
    return out;
  }
  async prune(olderThan: number) {
    const where = `(posted_at < ? AND status != 'picked') OR (status = 'new' AND source_id NOT IN (SELECT id FROM sources))`;
    const n = ((await this.db.get(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`, olderThan))?.n as number) ?? 0;
    if (n) {
      await this.db.run(`DELETE FROM snapshots WHERE post_id IN (SELECT id FROM posts WHERE ${where})`, olderThan);
      await this.db.run(`DELETE FROM posts WHERE ${where}`, olderThan);
    }
    return n;
  }
  async clearNew(sourceId?: string) {
    const where = sourceId ? "status = 'new' AND source_id = ?" : "status = 'new'";
    const args = sourceId ? [sourceId] : [];
    const n = ((await this.db.get(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`, ...args))?.n as number) ?? 0;
    await this.db.run(`DELETE FROM snapshots WHERE post_id IN (SELECT id FROM posts WHERE ${where})`, ...args);
    await this.db.run(`DELETE FROM posts WHERE ${where}`, ...args);
    return n;
  }
}

const toPost = (r: Row): Post => ({
  id: r.id, sourceId: r.source_id, username: r.username, permalink: r.permalink, mediaType: r.media_type, productType: r.product_type,
  caption: r.caption, postedAt: r.posted_at, media: JSON.parse(r.media), likes: r.likes, comments: r.comments,
  firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at, status: r.status,
});

/** Instagram allows 30 different hashtags per 7 days; known ids are reused for free. */
export class SqliteHashtagCache {
  static readonly weeklyLimit = 30;
  constructor(private db: Sql) {}
  async id(name: string) {
    return (await this.db.get("SELECT ig_id FROM hashtags WHERE name = ?", name) as Row | undefined)?.ig_id ?? null;
  }
  async usedSince(since: number) {
    return (await this.db.get("SELECT COUNT(*) AS n FROM hashtags WHERE MAX(created_at, COALESCE(used_at, 0)) >= ?", since) as Row).n as number;
  }
  async window(since: number, week: number) {
    return (await this.db.all(`SELECT name, MAX(created_at, COALESCE(used_at, 0)) AS last FROM hashtags
      WHERE MAX(created_at, COALESCE(used_at, 0)) >= ? ORDER BY last, name`, since) as Row[])
      .map((r) => ({ name: r.name as string, lastUsedAt: r.last as number, freeAt: (r.last as number) + week }));
  }
  async save(name: string, igId: string, at: number) {
    await this.db.run("INSERT OR REPLACE INTO hashtags (name, ig_id, created_at, used_at) VALUES (?,?,?,?)", name, igId, at, at);
  }
  async markUsed(name: string, at: number) {
    await this.db.run("UPDATE hashtags SET used_at = ? WHERE name = ?", at, name);
  }
}

export class SqliteSourceStatsRepo implements SourceStatsRepo {
  constructor(private db: Sql) {}
  async add(sourceId: string, at: number, followers: number) {
    await this.db.run("INSERT OR REPLACE INTO source_stats VALUES (?,?,?)", sourceId, at, followers);
  }
  async prune(before: number) {
    await this.db.run(`DELETE FROM source_stats WHERE at < ? AND at < (SELECT MAX(s2.at) FROM source_stats s2
        WHERE s2.source_id = source_stats.source_id AND s2.at < ?)`, before, before);
  }
  async growth(since: number) {
    const rows = await this.db.all("SELECT source_id, at, followers FROM source_stats ORDER BY source_id, at") as Row[];
    const by = new Map<string, Row[]>();
    for (const r of rows) by.set(r.source_id, [...(by.get(r.source_id) ?? []), r]);
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sourceId, list]) => {
      const last = list[list.length - 1];
      const base = list.find((r) => r.at >= since && r !== last) ?? (list[0] !== last ? list[0] : null);
      return { sourceId, followers: last.followers as number, before: base?.followers ?? null, beforeAt: base?.at ?? null };
    });
  }
}
