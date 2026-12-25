/** How many attempts something gets before it is locked, and for how long. */
export type ThrottlePolicy = {
  /** Attempts before the first lock. Every attempt after it locks again, for twice as long. */
  maxAttempts: number;
  lockMs: number;
  maxLockMs: number;
  /** The count starts again after this long without an attempt. At least maxLockMs. */
  forgetMs: number;
};

const MINUTE = 60_000;
const HOUR: number = 60 * MINUTE;

export type ThrottleKind =
  | "login"
  | "login-network"
  | "two-factor"
  | "password"
  | "register"
  | "forgot"
  | "device-email"
  | "link-count"
  | "browser-key";

export const THROTTLE_POLICIES: Readonly<Record<ThrottleKind, ThrottlePolicy>> = {
  /** Wrong passwords of one account. */
  login: { maxAttempts: 5, lockMs: MINUTE, maxLockMs: HOUR, forgetMs: 24 * HOUR },
  /** Wrong passwords from one network, over all accounts. High, because an office shares one address. */
  "login-network": { maxAttempts: 50, lockMs: MINUTE, maxLockMs: 15 * MINUTE, forgetMs: 15 * MINUTE },
  "two-factor": { maxAttempts: 5, lockMs: MINUTE, maxLockMs: HOUR, forgetMs: 24 * HOUR },
  /** The current password, asked again of a logged-in user. */
  password: { maxAttempts: 5, lockMs: MINUTE, maxLockMs: HOUR, forgetMs: 24 * HOUR },
  /** New accounts from one network. */
  register: { maxAttempts: 10, lockMs: 10 * MINUTE, maxLockMs: HOUR, forgetMs: HOUR },
  /** Emails about logins from new devices, to one account: enough to notice, too few to fill a mailbox. */
  "device-email": { maxAttempts: 10, lockMs: HOUR, maxLockMs: HOUR, forgetMs: HOUR },
  /** Reset emails asked for from one network. */
  forgot: { maxAttempts: 10, lockMs: 10 * MINUTE, maxLockMs: HOUR, forgetMs: HOUR },
  /**
   * Counted views and clicks of the public link pages from one network. Every count is a database write. High, because a
   * mobile carrier puts thousands of people behind one address.
   */
  "link-count": { maxAttempts: 600, lockMs: 10 * MINUTE, maxLockMs: 10 * MINUTE, forgetMs: 10 * MINUTE },
  /** Wrong keys of the browser extension from one network. A right key always works, also while this is locked. */
  "browser-key": { maxAttempts: 50, lockMs: MINUTE, maxLockMs: 15 * MINUTE, forgetMs: 15 * MINUTE },
};
