/** What is known about the browser that logs in. */
export type LoginClient = {
  userAgent?: string | null;
  /** The address the request came from, or null when it is not known. */
  ip?: string | null;
  /** The cookie of a browser that logged in to this account before. */
  deviceToken?: string | undefined;
};
