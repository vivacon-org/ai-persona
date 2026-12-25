import type { SqlValue } from "./model/database";

export function placeholders(count: number): string {
  return Array(count).fill("?").join(",");
}

/** For `id IN ${IN_LIST}` with idList(ids) as its one parameter: D1 allows 100 parameters in a query. */
export const IN_LIST: string = "(SELECT value FROM json_each(?))";

export function idList(ids: readonly string[]): string {
  return JSON.stringify(ids);
}

export function textOrNull(value: SqlValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}
