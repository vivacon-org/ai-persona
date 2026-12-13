export type LogLevel = "info" | "warn" | "error";

export type LogScalar = string | number | boolean | null | undefined;
export type LogData = Record<string, LogScalar | LogScalar[]>;

/** App log. Where lines end up (console, a file, the database, Cloudflare Workers Logs) is decided by the runtime. */
export interface Logger {
  info(msg: string, data?: LogData): void;
  warn(msg: string, data?: LogData): void;
  error(msg: string, data?: LogData): void;
}

export type Log = Logger;

/** Logs nothing (tests, one-off calls). */
export const quietLog: Logger = { info() {}, warn() {}, error() {} };
