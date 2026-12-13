import type { LogData, LogLevel } from "../../../../shared/domain/valueobject/log-level";

export interface LogRow {
  at: number;
  level: LogLevel;
  msg: string;
  data: LogData | null;
}
