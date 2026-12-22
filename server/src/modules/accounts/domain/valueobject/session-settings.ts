export const SESSION_COOKIE = "aip_session";
export const SESSION_DAYS = 30;
/** How long a password reset link works. */
export const RESET_TOKEN_MINUTES = 30;
/** One reset email per account per this many ms (a reset link already sent stays valid). */
export const RESET_EMAIL_GAP_MS = 60_000;
/** Failed logins before an account is locked for LOCK_MS. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 60_000;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;
