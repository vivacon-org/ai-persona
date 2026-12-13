import type { Candidate, FlowResult, Post, Publication, Snapshot, Source } from "../domain/model";
import { RATE_GAP_MS } from "../domain/scoring";
import type { CandidateRepo, PostRepo, PublicationRepo, ResultRepo, SourceRepo, MetricsRepo, MetricsRow, SourceStatsRepo, SettingsStore } from "../domain/ports";

// Storage on any SQLite: node:sqlite on the Mac, Cloudflare D1 (same SQL, see Sql). Tables: web/migrations/*.sql.
// Lists and nested data are JSON columns; queries stay simple and logic lives in the services.

/** The few calls the repositories need. Implemented by NodeSql (node:sqlite) and D1Sql (Cloudflare). */
export interface Sql {
  all(sql: string, ...params: unknown[]): Promise<Record<string, any>[]>;
  get(sql: string, ...params: unknown[]): Promise<Record<string, any> | undefined>;
  run(sql: string, ...params: unknown[]): Promise<void>;
  exec(sql: string): Promise<void>;
  batch(statements: { sql: string; params?: unknown[] }[]): Promise<void>;
}

function placeholders(n: number): string {
  return Array(n).fill("?").join(",");
}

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

/**
 * Applies missing migrations (the files in web/migrations, in order, loaded by node-db.ts) to the Mac database.
 * Tracked in schema_version. On Cloudflare, wrangler applies the same files before deploy (npm run cf:deploy).
 */
export async function migrate(sql: Sql, migrations: string[]) {
  await sql.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  let version = ((await sql.get("SELECT MAX(version) AS v FROM schema_version"))?.v as number | null) ?? 0;
  if (version === 0 && (await sql.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sources'"))) {
    version = 1; // database made before schema_version existed
    await sql.run("INSERT INTO schema_version VALUES (1)");
  }
  for (let i = version; i < migrations.length; i++) {
    for (const stmt of migrations[i].split(";").map((s) => s.trim()).filter(Boolean)) await sql.exec(stmt);
    await sql.run("INSERT INTO schema_version VALUES (?)", i + 1);
  }
}

type Row = Record<string, any>;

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
  /**
   * Saves the counts, then deletes the snapshots the ranking can never use again: it reads only the latest one and the newest
   * one at least RATE_GAP_MS older. Kept: everything in the last RATE_GAP_MS plus that one older snapshot (a few rows per post),
   * so the Trends list stays cheap (Cloudflare: 10 ms CPU, D1 rows read) and ranks exactly as with the full history.
   */
  private snapshotStmts(s: Snapshot) {
    return [
      { sql: INSERT_SNAPSHOT, params: [s.postId, s.at, s.likes, s.comments] },
      {
        sql: TRIM_SNAPSHOTS,
        params: [s.postId, s.postId, s.postId, RATE_GAP_MS],
      },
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
    // Too old, or waiting in Trends from a source that was removed.
    const where = `(posted_at < ? AND status != 'picked') OR (status = 'new' AND source_id NOT IN (SELECT id FROM sources))`;
    const n = ((await this.db.get(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`, olderThan))?.n as number) ?? 0;
    // Three statements whatever the number of posts (one D1 call each), not two per post.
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

export class SqliteCandidateRepo implements CandidateRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT data FROM candidates WHERE id = ?", id) as Row | undefined;
    return r ? toCandidate(r.data) : null;
  }
  async list() {
    return (await this.db.all("SELECT data FROM candidates ORDER BY created_at DESC, id") as Row[]).map((r) => toCandidate(r.data));
  }
  async save(c: Candidate) {
    await this.db.run("INSERT OR REPLACE INTO candidates VALUES (?,?,?,?,?)", c.id, c.postId, JSON.stringify(c), c.status, c.createdAt);
  }
}

export class SqliteResultRepo implements ResultRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT * FROM results WHERE id = ?", id) as Row | undefined;
    return r ? toResult(r) : null;
  }
  async findMany(ids: string[]) {
    const out = new Map<string, FlowResult>();
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      const rows = await this.db.all(`SELECT * FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk) as Row[];
      for (const r of rows) out.set(r.id, toResult(r));
    }
    return out;
  }
  async list() {
    return (await this.db.all("SELECT * FROM results ORDER BY created_at DESC, id") as Row[]).map(toResult);
  }
  async save(r: FlowResult) {
    await this.db.run(`INSERT OR REPLACE INTO results (id, candidate_id, file, status, created_at, media_index, width, height, bytes, status_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, r.id, r.candidateId, r.file, r.status, r.createdAt, r.mediaIndex, r.width ?? null, r.height ?? null, r.bytes ?? null, r.statusAt ?? null);
  }
  async remove(id: string) {
    await this.db.run("DELETE FROM results WHERE id = ?", id);
  }
  async removeMany(ids: string[]) {
    const unique = [...new Set(ids)].filter(Boolean);
    for (let i = 0; i < unique.length; i += 900) {
      const chunk = unique.slice(i, i + 900);
      await this.db.run(`DELETE FROM results WHERE id IN (${placeholders(chunk.length)})`, ...chunk);
    }
  }
}

const toResult = (r: Row): FlowResult =>
  ({ id: r.id, candidateId: r.candidate_id, mediaIndex: r.media_index ?? null, file: r.file, status: r.status, createdAt: r.created_at,
    width: r.width ?? null, height: r.height ?? null, bytes: r.bytes ?? null, statusAt: r.status_at ?? null });

export class SqlitePublicationRepo implements PublicationRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT data FROM publications WHERE id = ?", id) as Row | undefined;
    return r ? (JSON.parse(r.data) as Publication) : null;
  }
  async list() {
    return (await this.db.all("SELECT data FROM publications ORDER BY created_at DESC, id") as Row[]).map(
      (r) => JSON.parse(r.data) as Publication,
    );
  }
  async save(p: Publication) {
    await this.db.run("INSERT OR REPLACE INTO publications VALUES (?,?,?,?)", p.id, JSON.stringify(p), p.status, p.createdAt);
  }
  async saveIfUnchanged(previous: Publication, next: Publication) {
    const row = await this.db.get("UPDATE publications SET data = ?, status = ? WHERE id = ? AND data = ? RETURNING id",
      JSON.stringify(next), next.status, previous.id, JSON.stringify(previous));
    return Boolean(row);
  }
  async remove(id: string) {
    await this.db.run("DELETE FROM publications WHERE id = ?", id);
  }
}

/** Instagram allows 30 different hashtags per 7 days; known ids are reused for free. */
export class SqliteHashtagCache {
  static readonly weeklyLimit = 30;
  constructor(private db: Sql) {}
  async id(name: string) {
    return (await this.db.get("SELECT ig_id FROM hashtags WHERE name = ?", name) as Row | undefined)?.ig_id ?? null;
  }
  /**
   * Different hashtags used in the window. Meta counts hashtags "queried" in 7 days, so both the search and every
   * top_media read count (the safe reading of the rule).
   */
  async usedSince(since: number) {
    return (await this.db.get("SELECT COUNT(*) AS n FROM hashtags WHERE MAX(created_at, COALESCE(used_at, 0)) >= ?", since) as Row).n as number;
  }
  /** Hashtags in the window, with the time each one frees its slot (last use + 7 days). */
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

/** Counts AI calls per model for the rate limiter. */
export class SqliteCallLog {
  constructor(private db: Sql) {}
  async count(model: string, since: number) {
    return (await this.db.get("SELECT COUNT(*) AS n FROM api_calls WHERE model = ? AND at >= ?", model, since) as Row).n as number;
  }
  async oldestSince(model: string, since: number) {
    return (await this.db.get("SELECT MIN(at) AS t FROM api_calls WHERE model = ? AND at >= ?", model, since) as Row).t as number | null;
  }
  async add(model: string, at: number) {
    await this.db.run("INSERT INTO api_calls VALUES (?,?)", model, at);
  }
  /** The limiter looks back one day at most (per minute, per Pacific day), so older rows are never read. */
  async prune(before: number) {
    await this.db.run("DELETE FROM api_calls WHERE at < ?", before);
  }
}

/** node:sqlite on the Mac. */
export class NodeSql implements Sql {
  constructor(private db: import("node:sqlite").DatabaseSync) {}
  async all(sql: string, ...params: unknown[]) {
    return this.db.prepare(sql).all(...(params as never[])) as Record<string, any>[];
  }
  async get(sql: string, ...params: unknown[]) {
    return this.db.prepare(sql).get(...(params as never[])) as Record<string, any> | undefined;
  }
  async run(sql: string, ...params: unknown[]) {
    this.db.prepare(sql).run(...(params as never[]));
  }
  async exec(sql: string) {
    this.db.exec(sql);
  }
  async batch(statements: { sql: string; params?: unknown[] }[]) {
    if (!statements.length) return;
    this.db.exec("BEGIN");
    try {
      for (const s of statements) this.db.prepare(s.sql).run(...((s.params ?? []) as never[]));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}

/** Rows written before per-image prompts have no media / ideas lists. */
function toCandidate(data: string): Candidate {
  const c = JSON.parse(data) as Candidate;
  return { ...c, media: c.media ?? [], ideas: c.ideas ?? (c.media ?? []).map(() => null) };
}

export class SqliteMetricsRepo implements MetricsRepo {
  constructor(private db: Sql) {}
  async add(m: MetricsRow) {
    await this.db.run(`INSERT OR REPLACE INTO post_metrics (publication_id, at, media_id, reach, likes, comments, saved, shares, views, error)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, m.publicationId, m.at, m.mediaId, m.reach, m.likes, m.comments, m.saved, m.shares, m.views, m.error);
  }
  async list(): Promise<MetricsRow[]> {
    return (await this.db.all("SELECT * FROM post_metrics ORDER BY publication_id, at") as Row[]).map((r) => ({
      publicationId: r.publication_id, at: r.at, mediaId: r.media_id ?? null, reach: r.reach ?? null, likes: r.likes ?? null,
      comments: r.comments ?? null, saved: r.saved ?? null, shares: r.shares ?? null, views: r.views ?? null, error: r.error ?? null,
    }));
  }
}

export class SqliteSourceStatsRepo implements SourceStatsRepo {
  constructor(private db: Sql) {}
  async add(sourceId: string, at: number, followers: number) {
    await this.db.run("INSERT OR REPLACE INTO source_stats VALUES (?,?,?)", sourceId, at, followers);
  }
  async prune(before: number) {
    // Keep, per source, the newest reading before the cut: it is the "before" value when nothing newer is old enough.
    await this.db.run(`DELETE FROM source_stats WHERE at < ? AND at < (SELECT MAX(s2.at) FROM source_stats s2
        WHERE s2.source_id = source_stats.source_id AND s2.at < ?)`, before, before);
  }
  async growth(since: number) {
    const rows = await this.db.all("SELECT source_id, at, followers FROM source_stats ORDER BY source_id, at") as Row[];
    const by = new Map<string, Row[]>();
    for (const r of rows) by.set(r.source_id, [...(by.get(r.source_id) ?? []), r]);
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sourceId, list]) => {
      const last = list[list.length - 1];
      // The first reading inside the window, else the oldest one we have.
      const base = list.find((r) => r.at >= since && r !== last) ?? (list[0] !== last ? list[0] : null);
      return { sourceId, followers: last.followers as number, before: base?.followers ?? null, beforeAt: base?.at ?? null };
    });
  }
}

/** Key/value settings. Secret values are stored already encrypted by the caller. */
export class SqliteSettings implements SettingsStore {
  constructor(private db: Sql) {}
  async get(key: string): Promise<string | null> {
    return ((await this.db.get("SELECT value FROM settings WHERE key = ?", key))?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string) {
    await this.db.run("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", key, value, Date.now());
  }
  async delete(key: string) {
    await this.db.run("DELETE FROM settings WHERE key = ?", key);
  }
  async list(prefix: string) {
    const rows = await this.db.all("SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?", prefix.length, prefix);
    return Object.fromEntries(rows.map((r) => [r.key as string, r.value as string]));
  }
}

export interface LogRow {
  at: number;
  level: "info" | "warn" | "error";
  msg: string;
  data: Record<string, unknown> | null;
}

/** The app log in the database: what Settings → Logs shows, on the Mac and on Cloudflare alike. */
export class SqliteLogRepo {
  constructor(private db: Sql) {}
  async add(e: Omit<LogRow, "data"> & { data?: Record<string, unknown> }) {
    await this.db.run("INSERT INTO logs (at, level, msg, data) VALUES (?,?,?,?)", e.at, e.level, e.msg.slice(0, 2000), e.data ? JSON.stringify(e.data) : null);
  }
  /** Newest first. levels: which levels to return. */
  async list(since: number, levels: string[], limit = 300): Promise<LogRow[]> {
    const rows = await this.db.all(
      `SELECT at, level, msg, data FROM logs WHERE at >= ? AND level IN (${levels.map(() => "?").join(",")}) ORDER BY at DESC, rowid DESC LIMIT ?`,
      since, ...levels, limit);
    return rows.map((r) => ({ at: r.at, level: r.level, msg: r.msg, data: r.data ? JSON.parse(r.data) : null }));
  }
  async prune(before: number) {
    await this.db.run("DELETE FROM logs WHERE at < ?", before);
  }
}
