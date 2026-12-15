import type { LogData } from "../../../shared/domain/valueobject/log-level";
import type { LogRow } from "../valueobject/log-row";

/** The app log in the database: what Settings → Logs shows. */
export interface LogRepo {
  add(entry: Omit<LogRow, "data"> & { data?: LogData }): Promise<void>;
  list(since: number, levels: string[], limit?: number): Promise<LogRow[]>;
  prune(before: number): Promise<void>;
}
