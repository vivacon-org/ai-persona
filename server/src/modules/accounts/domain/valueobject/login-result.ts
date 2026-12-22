/** A new session: the tokens go into cookies, never into the database. */
export type LoginResult = {
  token: string;
  /** Marks this browser as one that logged in before (see DeviceTokens). */
  deviceToken: string;
  userId: string;
  personaId: string;
  email: string;
};
