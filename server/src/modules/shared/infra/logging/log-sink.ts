import type { LogEntry } from "./log-entry";

/** One place a log line goes to. The runtime picks the sinks (Mac: console + daily file; Cloudflare: Workers Logs). */
export interface LogSink {
  write(e: LogEntry): void | Promise<void>;
}
