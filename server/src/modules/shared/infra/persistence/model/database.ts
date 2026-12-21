export type SqlValue = string | number | boolean | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

/** The few calls the repositories need. Implemented by SqliteProvider (node:sqlite) and CloudflareD1Provider (Cloudflare). */
export interface Database {
  all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]>;
  get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined>;
  run(sql: string, ...params: SqlValue[]): Promise<void>;
  exec(sql: string): Promise<void>;
  /** Runs the statements in one transaction (all or nothing) and returns how many rows each one changed, in order. */
  batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<number[]>;
}
