import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import type { Database, SqlRow, SqlValue } from "./model/database";

/** Cloudflare D1: same SQL as local. */
export class CloudflareD1Provider implements Database {
  constructor(private db: D1Database) {}
  private stmt(sql: string, params: SqlValue[]): D1PreparedStatement {
    const statement: D1PreparedStatement = this.db.prepare(sql);
    return params.length ? statement.bind(...params) : statement;
  }
  async all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]> {
    return (await this.stmt(sql, params).all<SqlRow>()).results;
  }
  async get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined> {
    return (await this.stmt(sql, params).first<SqlRow>()) ?? undefined;
  }
  async run(sql: string, ...params: SqlValue[]): Promise<void> {
    await this.stmt(sql, params).run();
  }
  async exec(sql: string): Promise<void> {
    await this.db.prepare(sql).run();
  }
  async batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<number[]> {
    if (!statements.length) return [];
    const results: D1Result[] = await this.db.batch(
      statements.map((statement) => this.stmt(statement.sql, statement.params ?? [])),
    );
    return results.map((result) => Number(result.meta.changes ?? 0));
  }
}
