import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeSql } from "./node-sql";
import { migrate, type Database } from "./sqlite";

/** web/migrations: the same files wrangler applies to D1 ("wrangler d1 migrations apply"). */
const MIGRATIONS_DIR: string = join(import.meta.dirname, "../../../../../migrations");

/** The migration files' SQL, in order (0001_…, 0002_…). */
export function loadMigrations(dir = MIGRATIONS_DIR): string[] {
  return readdirSync(dir)
    .filter((fileName) => /^\d{4}_.*\.sql$/.test(fileName))
    .sort()
    .map((fileName) => readFileSync(join(dir, fileName), "utf8"));
}

/** Opens (and migrates) a local SQLite file, or ":memory:" for tests. */
export async function openNodeSql(path: string): Promise<Database> {
  const db: DatabaseSync = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  const database: Database = new NodeSql(db);
  await migrate(database, loadMigrations());
  return database;
}
