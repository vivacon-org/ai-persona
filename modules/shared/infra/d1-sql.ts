import type { Sql, SqlRow, SqlValue } from "./sqlite";

export interface D1Statement {
  all<T = SqlRow>(): Promise<{ results: T[] }>;
  first<T = SqlRow>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(sql: string): { bind(...v: SqlValue[]): D1Statement } & D1Statement;
  exec(sql: string): Promise<{ count: number }>;
  batch(statements: D1Statement[]): Promise<{ success: boolean }[]>;
}

/** Cloudflare D1: same SQL as the Mac. */
export class D1Sql implements Sql {
  constructor(private db: D1Database) {}
  private stmt(sql: string, params: SqlValue[]): D1Statement {
    const s = this.db.prepare(sql);
    return params.length ? s.bind(...params) : s;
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
    await this.db.batch(statements.map((s) => this.stmt(s.sql, s.params ?? [])));
  }
}
