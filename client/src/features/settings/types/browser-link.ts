/** The user's own browser as a worker, connected through the extension. */
export type BrowserLink = {
  /** A code was made. */
  linked: boolean;
  /** The extension has used it. */
  connected: boolean;
  /** A tab is at work or waits for jobs. */
  extension: boolean;
  /** Why it stopped; null while it works. */
  paused: string | null;
  usedToday: number;
  dailyLimit: number;
};
