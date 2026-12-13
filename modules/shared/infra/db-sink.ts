import type { SqliteLogRepo } from "../../settings";
import type { LogEntry, LogSink } from "./app-logger";

/** The database, so Settings → Logs can show the last days on both runtimes. Old lines are pruned by the hourly job. */
export class DbSink implements LogSink {
  static KEEP_DAYS = 7;
  constructor(private repo: SqliteLogRepo) {}
  write(e: LogEntry): Promise<void> {
    return this.repo.add(e);
  }
}
