import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** The database, so Settings → Logs can show the last days on both runtimes. Old lines are pruned by the hourly job. */
export class DbSink implements LogSink {
  static KEEP_DAYS: number = 7;
  constructor(private logRepo: { add(entry: LogEntry): Promise<void> }) {}
  write(entry: LogEntry): Promise<void> {
    return this.logRepo.add(entry);
  }
}
