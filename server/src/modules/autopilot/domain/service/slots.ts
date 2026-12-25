import { DAY } from "@/modules/shared/domain/port/clock";

const WEEK: number = 7 * DAY;

const formatters: Map<string, Intl.DateTimeFormat> = new Map();

function formatterOf(timeZone: string): Intl.DateTimeFormat {
  let formatter: Intl.DateTimeFormat | undefined = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isTimeZone(timeZone: string): boolean {
  try {
    formatterOf(timeZone);
    return timeZone !== "";
  } catch {
    return false;
  }
}

/** The clock on the wall in that zone at this moment, as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  const parts: Intl.DateTimeFormatPart[] = formatterOf(timeZone).formatToParts(new Date(at));
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
}

/** The moment the clock on the wall shows this. Asked twice, because the offset changes with summer time. */
function momentOf(wall: number, timeZone: string): number {
  const offsetAt = (at: number): number => wallClock(at, timeZone) - Math.floor(at / 1000) * 1000;
  return wall - offsetAt(wall - offsetAt(wall));
}

/** Every planned time from `from` up to `until`, in order. times: "HH:MM" on the wall in timeZone. */
export function slotsBetween(times: readonly string[], timeZone: string, from: number, until: number): number[] {
  const firstDay: number = Math.floor(wallClock(from, timeZone) / DAY) * DAY;
  const days: number = Math.ceil((until - from) / DAY) + 2;
  const slots: Set<number> = new Set();
  for (let day: number = 0; day < days; day++)
    for (const time of times) {
      const [hours = 0, minutes = 0]: number[] = time.split(":").map(Number);
      slots.add(momentOf(firstDay + day * DAY + (hours * 60 + minutes) * 60_000, timeZone));
    }
  return [...slots].filter((slot) => slot >= from && slot < until).sort((a, b) => a - b);
}

const dayOf = (at: number, timeZone: string): number => Math.floor(wallClock(at, timeZone) / DAY);

/**
 * The planned times from `from` up to `until` that no post has yet. taken: when the other posts go out. One that goes out
 * at another time of the day uses up the nearest planned time of that day.
 */
export function freeSlots(
  times: readonly string[],
  timeZone: string,
  from: number,
  until: number,
  taken: readonly number[],
): number[] {
  // Whole days, so that a post earlier today counts for today.
  const free: { slot: number; day: number }[] = slotsBetween(times, timeZone, from - DAY, until + DAY).map((slot) => ({
    slot,
    day: dayOf(slot, timeZone),
  }));
  for (const at of taken.filter((one) => one >= from - DAY && one < until + DAY).sort((a, b) => a - b)) {
    const day: number = dayOf(at, timeZone);
    const [nearest] = free
      .filter((one) => one.day === day)
      .sort((a, b) => Math.abs(a.slot - at) - Math.abs(b.slot - at) || a.slot - b.slot);
    if (nearest) free.splice(free.indexOf(nearest), 1);
  }
  return free.map(({ slot }) => slot).filter((slot) => slot >= from && slot < until);
}

/**
 * The time for the next post. Within a week the day with the fewest posts comes first, so every day gets one before any
 * day gets a second one. A full week moves the post to the week after.
 */
export function nextFreeSlot(
  times: readonly string[],
  timeZone: string,
  from: number,
  taken: readonly number[],
): number {
  const weeks: number = Math.ceil(taken.length / Math.max(1, times.length) / 7) + 2;
  const free: number[] = freeSlots(times, timeZone, from, from + weeks * WEEK, taken);
  const [first]: number[] = free;
  if (first === undefined) throw new Error("No free time for the post");
  const weekEnd: number = from + (Math.floor((first - from) / WEEK) + 1) * WEEK;
  const posts: Map<number, number> = new Map();
  for (const at of taken) posts.set(dayOf(at, timeZone), (posts.get(dayOf(at, timeZone)) ?? 0) + 1);
  const postsOnDayOf = (slot: number): number => posts.get(dayOf(slot, timeZone)) ?? 0;
  return free
    .filter((slot) => slot < weekEnd)
    .reduce((best, slot) => (postsOnDayOf(slot) < postsOnDayOf(best) ? slot : best));
}
