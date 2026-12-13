import type { LogData, LogLevel } from "../../../domain/valueobject/log-level";

export interface LogEntry {
  at: number;
  level: LogLevel;
  msg: string;
  data?: LogData;
}
