/** A new session: token goes into the cookie, never into the database. */
export type LoginResult = { token: string; userId: string; tenantId: string; email: string };
