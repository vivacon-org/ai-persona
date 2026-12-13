import type { Logger, LogLevel } from "../domain/logger";
import type { SqliteLogRepo } from "../../settings";

export interface LogEntry {
  at: number;
  level: LogLevel;
  msg: string;
  data?: Record<string, unknown>;
}

/** One place a log line goes to. The runtime picks the sinks (Mac: console + daily file; Cloudflare: Workers Logs). */
export interface LogSink {
  write(e: LogEntry): void | Promise<void>;
}

/** Sends each line to every sink. A sink that fails never breaks the app. flush() waits for slow sinks (the database). */
export class AppLogger implements Logger {
  private pending = new Set<Promise<void>>();
  constructor(private sinks: LogSink[], private now: () => number = Date.now) {}
  info(msg: string, data?: Record<string, unknown>) {
    this.write("info", msg, data);
  }
  warn(msg: string, data?: Record<string, unknown>) {
    this.write("warn", msg, data);
  }
  error(msg: string, data?: Record<string, unknown>) {
    this.write("error", msg, data);
  }
  /** Cloudflare stops a Worker when its response is sent: call this from waitUntil (or await it in cron and queue jobs). */
  async flush() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }
  private write(level: LogLevel, msg: string, data?: Record<string, unknown>) {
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

/** Console. json: one JSON object per line (Cloudflare Workers Logs indexes its fields); otherwise "[time] LEVEL text". */
export class ConsoleSink implements LogSink {
  constructor(private json: boolean) {}
  write(e: LogEntry) {
    const out = e.level === "error" ? console.error : e.level === "warn" ? console.warn : console.log;
    if (this.json) out(JSON.stringify({ level: e.level, msg: e.msg, ...e.data }));
    else out(`[${stamp(e.at)}] ${e.level === "info" ? "" : e.level.toUpperCase() + " "}${e.msg}`);
  }
}

/** The database, so Settings → Logs can show the last days on both runtimes. Old lines are pruned by the hourly job. */
export class DbSink implements LogSink {
  static KEEP_DAYS = 7;
  constructor(private repo: SqliteLogRepo) {}
  write(e: LogEntry) {
    return this.repo.add(e);
  }
}

/** Local time, "2026-12-10 15:04:05". */
export function stamp(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
