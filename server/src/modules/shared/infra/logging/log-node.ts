import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stamp } from "./app-logger";
import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** Mac only: one file per day, ~/ai-persona/logs/app-2026-12-10.log. Files older than keepDays are deleted. */
export class FileSink implements LogSink {
  private day = "";
  constructor(private dir: string, private keepDays = 14) {
    mkdirSync(dir, { recursive: true });
  }
  write(e: LogEntry) {
    const day = stamp(e.at).slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.prune(e.at);
    }
    const data = e.data ? " " + JSON.stringify(e.data) : "";
    appendFileSync(join(this.dir, `app-${day}.log`), `${stamp(e.at)} ${e.level.toUpperCase().padEnd(5)} ${e.msg}${data}\n`);
  }
  private prune(now: number) {
    const oldest = stamp(now - this.keepDays * 86_400_000).slice(0, 10);
    for (const f of readdirSync(this.dir)) {
      const m = f.match(/^app-(\d{4}-\d{2}-\d{2})\.log$/);
      if (m?.[1] && m[1] < oldest) rmSync(join(this.dir, f), { force: true });
    }
  }
}
