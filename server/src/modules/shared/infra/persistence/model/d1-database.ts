import type { SqlValue } from "./database";
import type { D1Statement } from "./d1-statement";

export interface D1Database {
  prepare(sql: string): { bind(...values: SqlValue[]): D1Statement } & D1Statement;
  exec(sql: string): Promise<{ count: number }>;
  batch(statements: D1Statement[]): Promise<{ success: boolean }[]>;
}
