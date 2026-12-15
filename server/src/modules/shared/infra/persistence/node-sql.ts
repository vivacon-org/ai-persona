import type { Database, SqlRow, SqlValue } from "./sqlite";

/** node:sqlite on the Mac. */
export class NodeSql implements Database {
  constructor(private db: import("node:sqlite").DatabaseSync) {}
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
  async batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<void> {
    if (!statements.length) return;
    this.db.exec("BEGIN");
    try {
      for (const statement of statements) this.db.prepare(statement.sql).run(...((statement.params ?? []) as never[]));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
