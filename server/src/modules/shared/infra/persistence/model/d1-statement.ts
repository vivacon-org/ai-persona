import type { SqlRow } from "./database";

export interface D1Statement {
  all<T = SqlRow>(): Promise<{ results: T[] }>;
  first<T = SqlRow>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}
