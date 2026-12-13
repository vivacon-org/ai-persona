export type LogLevel = "info" | "warn" | "error";

/** App log. Where lines end up (console, a file, the database, Cloudflare Workers Logs) is decided by the runtime. */
export interface Logger {
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
}

export type Log = Logger;

/** Logs nothing (tests, one-off calls). */
export const quietLog: Logger = { info() {}, warn() {}, error() {} };
