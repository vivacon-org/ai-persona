import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database, SqlRow, SqlValue } from "./model/database";

const BUNDLED_MIGRATIONS: string = join(import.meta.dirname, "migrations");
const MIGRATIONS_DIR: string = existsSync(BUNDLED_MIGRATIONS)
  ? BUNDLED_MIGRATIONS
  : join(import.meta.dirname, "../../../../../migrations");

/** The migration files' SQL, in order (0001_…, 0002_…). */
export function loadMigrations(dir = MIGRATIONS_DIR): string[] {
  return readdirSync(dir)
    .filter((fileName) => /^\d{4}_.*\.sql$/.test(fileName))
    .sort()
    .map((fileName) => readFileSync(join(dir, fileName), "utf8"));
}

/**
 * Applies missing migrations (the files in migrations/, in order) to the local SQLite database.
 * Tracked in schema_version. On Cloudflare, wrangler applies the same files before deploy (npm run cf:deploy).
 */
export async function migrate(database: Database, migrations: string[]): Promise<void> {
  await database.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  let version: number = ((await database.get("SELECT MAX(version) AS v FROM schema_version"))?.v as number | null) ?? 0;
  if (
    version === 0 &&
    (await database.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sources'"))
  ) {
    version = 1; // database made before schema_version existed
    await database.run("INSERT INTO schema_version VALUES (1)");
  }
  for (let i: number = version; i < migrations.length; i++) {
    // One transaction with its version: a stop half way leaves the database as it was, and the next start tries again.
    await database.batch([
      ...(migrations[i] ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((sql) => ({ sql })),
      { sql: "INSERT INTO schema_version VALUES (?)", params: [i + 1] },
    ]);
  }
}

/** Opens (and migrates) a local SQLite file, or ":memory:" for tests. */
export async function openNodeSql(path: string): Promise<Database> {
  const db: DatabaseSync = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  const database: Database = new SqliteProvider(db);
  await migrate(database, loadMigrations());
  return database;
}

/** node:sqlite locally. */
export class SqliteProvider implements Database {
  constructor(private db: DatabaseSync) {}
  async all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]> {
    return this.db.prepare(sql).all(...(params as never[])) as SqlRow[];
  }
  async get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined> {
    return this.db.prepare(sql).get(...(params as never[])) as SqlRow | undefined;
  }
  async run(sql: string, ...params: SqlValue[]): Promise<void> {
    this.db.prepare(sql).run(...(params as never[]));
  }
  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }
  async batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<number[]> {
    if (!statements.length) return [];
    this.db.exec("BEGIN");
    try {
      const changes: number[] = statements.map((statement) =>
        Number(this.db.prepare(statement.sql).run(...((statement.params ?? []) as never[])).changes),
      );
      this.db.exec("COMMIT");
      return changes;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
