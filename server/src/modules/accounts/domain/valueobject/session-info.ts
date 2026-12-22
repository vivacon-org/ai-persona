/** A valid login session, resolved from the session cookie. */
export type SessionInfo = {
  /** SHA-256 of the cookie token (the token itself is never stored). */
  sessionId: string;
  userId: string;
  personaId: string;
  email: string;
  keysVersion: number;
  expiresAt: number;
};
