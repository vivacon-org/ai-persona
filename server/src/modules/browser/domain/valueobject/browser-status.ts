export type BrowserStatus = {
  /** A key was made for the extension. */
  linked: boolean;
  /** The extension has used that key to ask for work. */
  connected: boolean;
  /** A tab is at work, or asked for some just now. */
  extension: boolean;
  /** Why no job starts, until the user resumes; null while it works. */
  paused: string | null;
  queued: number;
  running: number;
  /** In the last 24 hours. */
  usedToday: number;
  dailyLimit: number;
};
