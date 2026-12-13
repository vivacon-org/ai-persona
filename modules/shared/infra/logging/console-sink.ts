import { stamp } from "./app-logger";
import type { LogEntry } from "./log-entry";
import type { LogSink } from "./log-sink";

/** Console. json: one JSON object per line (Cloudflare Workers Logs indexes its fields); otherwise "[time] LEVEL text". */
export class ConsoleSink implements LogSink {
  constructor(private json: boolean) {}
  write(e: LogEntry): void {
    const out = e.level === "error" ? console.error : e.level === "warn" ? console.warn : console.log;
    if (this.json) out(JSON.stringify({ level: e.level, msg: e.msg, ...e.data }));
    else out(`[${stamp(e.at)}] ${e.level === "info" ? "" : e.level.toUpperCase() + " "}${e.msg}`);
  }
}
