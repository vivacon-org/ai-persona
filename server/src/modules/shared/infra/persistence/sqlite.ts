// Storage on any SQLite: node:sqlite on the Mac, Cloudflare D1 (same SQL, see Sql). Tables: migrations/*.sql.

export type SqlValue = string | number | boolean | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

/** The few calls the repositories need. Implemented by NodeSql (node:sqlite) and D1Sql (Cloudflare). */
export interface Database {
  all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]>;
  get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined>;
  run(sql: string, ...params: SqlValue[]): Promise<void>;
  exec(sql: string): Promise<void>;
  batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<void>;
}

export function placeholders(count: number): string {
  return Array(count).fill("?").join(",");
}

/**
 * Applies missing migrations (the files in migrations/, in order, loaded by node-db.ts) to the Mac database.
 * Tracked in schema_version. On Cloudflare, wrangler applies the same files before deploy (npm run cf:deploy).
 */
export async function migrate(database: Database, migrations: string[]): Promise<void> {
  await database.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  let version: number = ((await database.get("SELECT MAX(version) AS v FROM schema_version"))?.v as number | null) ?? 0;
  if (version === 0 && (await database.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sources'"))) {
    version = 1; // database made before schema_version existed
    await database.run("INSERT INTO schema_version VALUES (1)");
  }
  for (let i: number = version; i < migrations.length; i++) {
    for (const statement of (migrations[i] ?? "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean))
      await database.exec(statement);
    await database.run("INSERT INTO schema_version VALUES (?)", i + 1);
  }
}
