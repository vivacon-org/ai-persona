import type { Logger } from "@/modules/shared/domain/port/logger";
import type { LogData, LogLevel } from "@/modules/shared/domain/valueobject/log-level";
import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** Local time, "2026-12-10 15:04:05". */
export function stamp(ms: number): string {
  const date: Date = new Date(ms);
  const pad: (value: number) => string = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Sends each line to every sink. A sink that fails never breaks the app. flush() waits for slow sinks (the database). */
export class AppLogger implements Logger {
  private pending: Set<Promise<void>> = new Set<Promise<void>>();
  constructor(
    private sinks: LogSink[],
    private now: () => number = Date.now,
  ) {}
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
    const entry: LogEntry = { at: this.now(), level, msg, ...(data ? { data } : {}) };
    for (const sink of this.sinks) {
      try {
        const pendingWrite: void | Promise<void> = sink.write(entry);
        if (pendingWrite) {
          const trackedWrite: Promise<void> = pendingWrite
            .catch(() => {})
            .finally(() => this.pending.delete(trackedWrite));
          this.pending.add(trackedWrite);
        }
      } catch {
        // a broken sink must not break the app
      }
    }
  }
}
