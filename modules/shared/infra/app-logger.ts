import type { LogData, Logger, LogLevel } from "../domain/logger";

export interface LogEntry {
  at: number;
  level: LogLevel;
  msg: string;
  data?: LogData;
}

/** One place a log line goes to. The runtime picks the sinks (Mac: console + daily file; Cloudflare: Workers Logs). */
export interface LogSink {
  write(e: LogEntry): void | Promise<void>;
}

/** Local time, "2026-12-10 15:04:05". */
export function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Sends each line to every sink. A sink that fails never breaks the app. flush() waits for slow sinks (the database). */
export class AppLogger implements Logger {
  private pending = new Set<Promise<void>>();
  constructor(private sinks: LogSink[], private now: () => number = Date.now) {}
  info(msg: string, data?: LogData): void {
    this.write("info", msg, data);
  }
  warn(msg: string, data?: LogData): void {
    this.write("warn", msg, data);
  }
  error(msg: string, data?: LogData): void {
    this.write("error", msg, data);
  }
  /** Cloudflare stops a Worker when its response is sent: call this from waitUntil (or await it in cron and queue jobs). */
  async flush(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }
  private write(level: LogLevel, msg: string, data?: LogData): void {
    const e: LogEntry = { at: this.now(), level, msg, ...(data ? { data } : {}) };
    for (const s of this.sinks) {
      try {
        const p = s.write(e);
        if (p) {
          const q: Promise<void> = p.catch(() => {}).finally(() => this.pending.delete(q));
          this.pending.add(q);
        }
      } catch {
        // a broken sink must not break the app
      }
    }
  }
}
