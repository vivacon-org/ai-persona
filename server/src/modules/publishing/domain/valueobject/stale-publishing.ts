/** A post left in "publishing" longer than this (process stopped half way) is given back to the user as failed. */
export const STALE_PUBLISHING_MS: number = 15 * 60_000;

/** Posts in "publishing" last updated before this time are stale. */
export function stalePublishingCutoff(now: number): number {
  return now - STALE_PUBLISHING_MS;
}
