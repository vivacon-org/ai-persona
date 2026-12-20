import type { LogData, LogLevel } from "@/modules/shared/domain/valueobject/log-level";

export type LogRow = {
  at: number;
  level: LogLevel;
  msg: string;
  data: LogData | null;
};
