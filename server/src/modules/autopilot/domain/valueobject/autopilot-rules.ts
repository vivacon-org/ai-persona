import { DAY, HOUR } from "@/modules/shared/domain/port/clock";

const MINUTE: number = 60_000;

/** How Autopilot works, in one place. */
export const AUTOPILOT_RULES = {
  /** A picture or clip needs this score to go on without a second look. */
  passScore: 75,
  /** Slides of a carousel at most, however many the trend has: each one costs a picture or a clip. */
  slides: 5,
  /** Pictures made for one slide at most; the best one is kept. */
  pictures: 3,
  /** A run is given up after this many errors. */
  failures: 3,
  /** Posts are prepared this long ahead. */
  aheadMs: 2 * DAY,
  /** No new post is started for a time nearer than this. */
  leadMs: HOUR,
  /** A post not approved this long before its time moves to the next free one. */
  lateMs: 5 * MINUTE,
  /** New posts in 24 hours: this many for each planned time a day, so rejecting a lot cannot spend without end. */
  startsPerSlot: 3,
  /** Longer than any step takes. */
  leaseMs: 14 * MINUTE,
  /** A trend older than this is no longer one. */
  trendDays: 14,
  /** Someone who waits for a post waits this long at most for newer trends. */
  trendsMs: 2 * MINUTE,
} as const;
