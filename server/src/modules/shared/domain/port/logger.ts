import type { LogData } from "@/modules/shared/domain/valueobject/log-level";

/** App log. Where lines end up (console, a file, the database, Cloudflare Workers Logs) is decided by the runtime. */
export interface Logger {
  info(msg: string, data?: LogData): void;
  warn(msg: string, data?: LogData): void;
  error(msg: string, data?: LogData): void;
  flush?(): Promise<void>;
}

export type Log = Logger;

/** Logs nothing (tests, one-off calls). */
export const quietLog: Logger = { info() {}, warn() {}, error() {} };
