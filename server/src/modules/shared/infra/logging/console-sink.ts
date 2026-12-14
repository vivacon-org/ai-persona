import { stamp } from "./app-logger";
import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** Console. json: one JSON object per line (Cloudflare Workers Logs indexes its fields); otherwise "[time] LEVEL text". */
export class ConsoleSink implements LogSink {
  constructor(private json: boolean) {}
  write(entry: LogEntry): void {
    const output: (line: string) => void =
      entry.level === "error" ? console.error : entry.level === "warn" ? console.warn : console.log;
    if (this.json) output(JSON.stringify({ level: entry.level, msg: entry.msg, ...entry.data }));
    else output(`[${stamp(entry.at)}] ${entry.level === "info" ? "" : entry.level.toUpperCase() + " "}${entry.msg}`);
  }
}
