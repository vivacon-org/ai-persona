import type { CallLogRepo } from "@/modules/shared/domain/port/call-log-repo";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { QuotaLimiter } from "./model/quota-limiter";

const MINUTE: 60000 = 60_000;
const PACIFIC_FORMATTER: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Start of the current day in Pacific time, when Google resets daily quotas. */
export function pacificDayStart(now: number): number {
  const parts: Intl.DateTimeFormatPart[] = PACIFIC_FORMATTER.formatToParts(new Date(now));
  const get: (partType: string) => number = (partType: string) =>
    Number(parts.find((part) => part.type === partType)!.value);
  const elapsed: number = ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 + (now % 1000);
  return now - elapsed;
}

/** Per-model limits: waits when the per-minute limit is reached, stops when the daily one is. */
export class RateLimiter implements QuotaLimiter {
  constructor(
    private callLogRepo: CallLogRepo,
    private limits: Record<string, { rpm: number; rpd: number }>,
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async acquire(model: string): Promise<void> {
    const limit: { rpm: number; rpd: number } | undefined = this.limits[model];
    if (limit) {
      if ((await this.callLogRepo.count(model, pacificDayStart(this.now()))) >= limit.rpd) {
        throw new QuotaExhausted(`${model}: ${limit.rpd} requests used today (resets at midnight Pacific)`);
      }
      while ((await this.callLogRepo.count(model, this.now() - MINUTE)) >= limit.rpm) {
        const oldest: number = (await this.callLogRepo.oldestSince(model, this.now() - MINUTE)) ?? this.now();
        await this.sleep(Math.max(1000, oldest + MINUTE - this.now() + 250));
      }
    }
    await this.callLogRepo.add(model, this.now());
  }

  async usedToday(model: string): Promise<number> {
    return this.callLogRepo.count(model, pacificDayStart(this.now()));
  }

  async usedTodayAll(): Promise<Record<string, number>> {
    return this.callLogRepo.countAll(pacificDayStart(this.now()));
  }

  async prune(before: number): Promise<void> {
    await this.callLogRepo.prune(before);
  }
}
