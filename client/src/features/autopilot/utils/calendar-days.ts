const DAY: number = 86_400_000;

/** The date on the wall in that zone, as "2026-12-31". */
export function dayKey(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Midnight UTC of a day: only for counting days and for writing the date. */
export function dayDate(key: string): number {
  return Date.parse(key + "T00:00:00Z");
}

/** The `count` days from that one on. */
export function daysFrom(key: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => new Date(dayDate(key) + index * DAY).toISOString().slice(0, 10));
}

/** Two weeks from the Monday of the week with that day; weeks moves them. */
export function twoWeeks(today: string, weeks: number): string[] {
  const sinceMonday: number = (new Date(dayDate(today)).getUTCDay() + 6) % 7;
  const monday: number = dayDate(today) + (weeks * 7 - sinceMonday) * DAY;
  return daysFrom(new Date(monday).toISOString().slice(0, 10), 14);
}
