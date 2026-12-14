import type { LogData, LogLevel } from "../../../../shared/domain/valueobject/log-level";

export type LogRow = {
  at: number;
  level: LogLevel;
  msg: string;
  data: LogData | null;
};
