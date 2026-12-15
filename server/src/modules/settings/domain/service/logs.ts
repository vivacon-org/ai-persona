import type { LogData } from "../../../shared/domain/valueobject/log-level";
import type { LogRepo } from "../port/log-repo";
import type { LogRow } from "../valueobject/log-row";

/** Application logs stored in the database (Settings → Logs). */
export class LogService {
  constructor(private logRepo: LogRepo) {}

  add(entry: Omit<LogRow, "data"> & { data?: LogData }): Promise<void> {
    return this.logRepo.add(entry);
  }

  list(since: number, levels: string[], limit?: number): Promise<LogRow[]> {
    return this.logRepo.list(since, levels, limit);
  }

  prune(before: number): Promise<void> {
    return this.logRepo.prune(before);
  }
}
