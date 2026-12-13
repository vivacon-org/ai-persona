export type LogLevel = "info" | "warn" | "error";

export type LogScalar = string | number | boolean | null | undefined;
export type LogData = Record<string, LogScalar | LogScalar[]>;
