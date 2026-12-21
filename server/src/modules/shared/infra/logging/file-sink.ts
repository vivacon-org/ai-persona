import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stamp } from "./app-logger";
import type { LogEntry } from "./model/log-entry";
import type { LogSink } from "./model/log-sink";

/** Mac only: one file per day, ~/ai-persona/logs/app-2026-12-10.log. Files older than keepDays are deleted. */
export class FileSink implements LogSink {
  private day: string = "";
  constructor(
    private dir: string,
    private keepDays: number = 14,
  ) {
    mkdirSync(dir, { recursive: true });
  }
  write(entry: LogEntry): void {
    const day: string = stamp(entry.at).slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.prune(entry.at);
    }
    const data: string = entry.data ? " " + JSON.stringify(entry.data) : "";
    appendFileSync(
      join(this.dir, `app-${day}.log`),
      `${stamp(entry.at)} ${entry.level.toUpperCase().padEnd(5)} ${entry.msg}${data}\n`,
    );
  }
  private prune(now: number) {
    const oldest: string = stamp(now - this.keepDays * 86_400_000).slice(0, 10);
    for (const fileName of readdirSync(this.dir)) {
      const match: RegExpMatchArray | null = fileName.match(/^app-(\d{4}-\d{2}-\d{2})\.log$/);
      if (match?.[1] && match[1] < oldest) rmSync(join(this.dir, fileName), { force: true });
    }
  }
}
