// Storage on any SQLite: node:sqlite on the Mac, Cloudflare D1 (same SQL, see Sql). Tables: migrations/*.sql.

export type SqlRow = Record<string, unknown>;

/** The few calls the repositories need. Implemented by NodeSql (node:sqlite) and D1Sql (Cloudflare). */
export interface Sql {
  all(sql: string, ...params: unknown[]): Promise<SqlRow[]>;
  get(sql: string, ...params: unknown[]): Promise<SqlRow | undefined>;
  run(sql: string, ...params: unknown[]): Promise<void>;
  exec(sql: string): Promise<void>;
  batch(statements: { sql: string; params?: unknown[] }[]): Promise<void>;
}

export function placeholders(n: number): string {
  return Array(n).fill("?").join(",");
}

/**
 * Applies missing migrations (the files in migrations/, in order, loaded by node-db.ts) to the Mac database.
 * Tracked in schema_version. On Cloudflare, wrangler applies the same files before deploy (npm run cf:deploy).
 */
export async function migrate(sql: Sql, migrations: string[]): Promise<void> {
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

/** Counts AI calls per model for the rate limiter. */
export class SqliteCallLog {
  constructor(private db: Sql) {}
  async count(model: string, since: number): Promise<number> {
    return Number((await this.db.get("SELECT COUNT(*) AS n FROM api_calls WHERE model = ? AND at >= ?", model, since))?.n ?? 0);
  }
  async oldestSince(model: string, since: number): Promise<number | null> {
    return ((await this.db.get("SELECT MIN(at) AS t FROM api_calls WHERE model = ? AND at >= ?", model, since))?.t as number | null) ?? null;
  }
  async add(model: string, at: number): Promise<void> {
    await this.db.run("INSERT INTO api_calls VALUES (?,?)", model, at);
  }
  /** The limiter looks back one day at most (per minute, per Pacific day), so older rows are never read. */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM api_calls WHERE at < ?", before);
  }
}

/** node:sqlite on the Mac. */
export class NodeSql implements Sql {
  constructor(private db: import("node:sqlite").DatabaseSync) {}
  async all(sql: string, ...params: unknown[]): Promise<SqlRow[]> {
    return this.db.prepare(sql).all(...(params as never[])) as SqlRow[];
  }
  async get(sql: string, ...params: unknown[]): Promise<SqlRow | undefined> {
    return this.db.prepare(sql).get(...(params as never[])) as SqlRow | undefined;
  }
  async run(sql: string, ...params: unknown[]): Promise<void> {
    this.db.prepare(sql).run(...(params as never[]));
  }
  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }
  async batch(statements: { sql: string; params?: unknown[] }[]): Promise<void> {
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
