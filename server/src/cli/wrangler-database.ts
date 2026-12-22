import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { d1Statements, lit, type D1Target } from "./wrangler";

/** Puts the parameters into the SQL as literals (wrangler d1 execute --command takes none). Placeholders are "?" outside quotes. */
export function inlineParams(sql: string, params: SqlValue[]): string {
  let index: number = 0;
  let quoted: boolean = false;
  let out: string = "";
  for (const char of sql) {
    if (char === "'") quoted = !quoted;
    if (char === "?" && !quoted) {
      if (index >= params.length) throw new Error("Not enough SQL parameters");
      out += lit(params[index++]);
    } else out += char;
  }
  if (index !== params.length) throw new Error("Too many SQL parameters");
  return out;
}

/**
 * The Cloudflare database from this Mac, through wrangler (npm run account -- --remote). Slow (one wrangler run per
 * call) but needs only your wrangler login. A batch runs as one wrangler command.
 */
export class WranglerDatabase implements Database {
  constructor(private target: D1Target) {}

  async all(sql: string, ...params: SqlValue[]): Promise<SqlRow[]> {
    return d1Statements(inlineParams(sql, params), this.target).at(-1)?.results ?? [];
  }
  async get(sql: string, ...params: SqlValue[]): Promise<SqlRow | undefined> {
    return (await this.all(sql, ...params))[0];
  }
  async run(sql: string, ...params: SqlValue[]): Promise<void> {
    d1Statements(inlineParams(sql, params), this.target);
  }
  async exec(sql: string): Promise<void> {
    d1Statements(sql, this.target);
  }
  async batch(statements: { sql: string; params?: SqlValue[] }[]): Promise<number[]> {
    if (!statements.length) return [];
    const sql: string = statements.map((statement) => inlineParams(statement.sql, statement.params ?? [])).join(";\n");
    return d1Statements(sql, this.target).map((result) => result.meta?.changes ?? 0);
  }
}
