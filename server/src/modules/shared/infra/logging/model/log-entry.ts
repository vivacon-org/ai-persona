import type { LogData, LogLevel } from "../../../domain/valueobject/log-level";

export type LogEntry = {
  at: number;
  level: LogLevel;
  msg: string;
  data?: LogData;
};
