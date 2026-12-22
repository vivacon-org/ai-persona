export const SESSION_COOKIE = "aip_session";
export const SESSION_DAYS = 30;
/** How long a password reset link works. */
export const RESET_TOKEN_MINUTES = 30;
/** One reset email per account per this many ms (a reset link already sent stays valid). */
export const RESET_EMAIL_GAP_MS = 60_000;
/** How long a login waits for its two-factor code. */
export const CHALLENGE_MINUTES = 10;
/** Marks a browser that logged in before (DeviceTokens). Sent to the login routes only. */
export const DEVICE_COOKIE = "aip_device";
export const DEVICE_DAYS = 180;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;
