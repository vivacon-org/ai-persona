// Storage on any SQLite: node:sqlite on the Mac, Cloudflare D1 (same SQL, see Sql). Tables: migrations/*.sql.

/** The few calls the repositories need. Implemented by NodeSql (node:sqlite) and D1Sql (Cloudflare). */
export interface Sql {
  all(sql: string, ...params: unknown[]): Promise<Record<string, any>[]>;
  get(sql: string, ...params: unknown[]): Promise<Record<string, any> | undefined>;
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
