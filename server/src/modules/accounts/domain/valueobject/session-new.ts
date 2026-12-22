/** A session row to store. id is the SHA-256 of the token in the cookie. */
export type SessionNew = {
  id: string;
  userId: string;
  tenantId: string;
  createdAt: number;
  expiresAt: number;
  userAgent: string | null;
};
