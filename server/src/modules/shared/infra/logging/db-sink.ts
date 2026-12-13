import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** The database, so Settings → Logs can show the last days on both runtimes. Old lines are pruned by the hourly job. */
export class DbSink implements LogSink {
  static KEEP_DAYS = 7;
  constructor(private repo: { add(e: LogEntry): Promise<void> }) {}
  write(e: LogEntry): Promise<void> {
    return this.repo.add(e);
  }
}
