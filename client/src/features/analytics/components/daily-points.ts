import type { MetricReading } from "@/features/analytics/types";

export type DayPoint = { day: number; value: number | null; carried?: true };
const dayMs: number = 86_400_000;

/** Represent local calendar dates on a UTC scale so daylight saving never changes day spacing. */
function calendarDay(at: number): number {
  const date: Date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dailyPoints(
  readings: MetricReading[],
  publishedAt: number | null,
  now: number,
  daily = false,
): DayPoint[] {
  // YouTube reports use Pacific calendar dates. Their ISO day labels are encoded as UTC midnight.
  const dayOf: (at: number) => number = daily ? pacificDay : calendarDay;
  const latest: Map<number, MetricReading> = new Map();
  const last: number = dayOf(now);
  let firstReading: number = last;
  for (const reading of readings) {
    const day: number = daily ? reading.at : calendarDay(reading.at);
    if ((latest.get(day)?.at ?? -Infinity) <= reading.at) latest.set(day, reading);
    firstReading = Math.min(firstReading, day);
  }
  const first: number = Math.min(last, publishedAt === null ? firstReading : dayOf(publishedAt));
  // Daily reports contain increments. Saved snapshots already contain totals.
  let total: number | null = null;
  return Array.from({ length: (last - first) / dayMs + 1 }, (_, index) => {
    const day: number = first + index * dayMs;
    const value: number | undefined = latest.get(day)?.value;
    // Keep the line level across gaps without inventing readings before tracking began.
    if (value === undefined) return total === null ? { day, value: null } : { day, value: total, carried: true };
    if (daily) total = (total ?? 0) + value;
    else if (value !== 0 || total === null) total = value;
    return { day, value: total };
  });
}

const pacific: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function pacificDay(at: number): number {
  return Date.parse(pacific.format(at));
}
