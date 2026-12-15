import type { Database, SqlRow, SqlValue } from "./model/database";
import type { D1Database } from "./model/d1-database";
import type { D1Statement } from "./model/d1-statement";

/** Cloudflare D1: same SQL as the Mac. */
export class CloudflareD1Provider implements Database {
  constructor(private db: D1Database) {}
  private stmt(sql: string, params: SqlValue[]): D1Statement {
    const statement: { bind(...values: SqlValue[]): D1Statement } & D1Statement = this.db.prepare(sql);
    return params.length ? statement.bind(...params) : statement;
  }
  async all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]> {
    return (await this.stmt(sql, params).all()).results;
  }
  async get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined> {
    return (await this.stmt(sql, params).first()) ?? undefined;
  }
  async run(sql: string, ...params: SqlValue[]): Promise<void> {
    await this.stmt(sql, params).run();
  }
  async exec(sql: string): Promise<void> {
    await this.db.prepare(sql).run();
  }
  async batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<void> {
    if (!statements.length) return;
    await this.db.batch(statements.map((statement) => this.stmt(statement.sql, statement.params ?? [])));
  }
}
