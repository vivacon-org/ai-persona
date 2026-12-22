/** Sizes and ages the inbox works with. */
export const INBOX_LIMITS = {
  /** Longest reply every supported network accepts. */
  reply: 1000,
  /** Longest comment text kept. */
  text: 4000,
  /** Items per list. */
  list: 200,
  /** A sync imports comments this recent, so a first sync is not flooded with old ones. */
  syncDays: 30,
  /** A reply still "sending" after this long was cut off. */
  sendingMinutes: 5,
  /** Mentions filled in per sync (one request each). */
  mentions: 10,
} as const;
