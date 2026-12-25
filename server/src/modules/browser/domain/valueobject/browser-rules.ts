const MINUTE = 60_000;

/** Limits of the work in the user's browser. */
export const BROWSER_RULES = {
  /** Jobs of one persona in 24 hours: each one costs the user's own credits, and a burst looks like a robot. */
  dailyLimit: 30,
  maxQueued: 20,
  /** A job that no tab took. Longer than anyone waits for it. */
  queueMs: 8 * MINUTE,
  /** Longer than the extension waits for a video, so it only passes when the tab is gone. */
  leaseMs: 10 * MINUTE,
  /** How long a finished file waits for the same order. Shorter than temporary files are kept. */
  keepMs: 20 * 60 * MINUTE,
  /** The extension asks again every 20 seconds while it has nothing to do. */
  seenMs: 75_000,
  /** How long one question for work stays open, and how often it looks. */
  claimMs: 20_000,
  claimEveryMs: 2_000,
} as const;
