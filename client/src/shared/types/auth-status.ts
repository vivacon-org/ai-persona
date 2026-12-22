/** One persona of the account: its own social accounts, posts, trends and comments. */
export type Persona = { id: string; name: string };

export type AuthStatus = {
  loggedIn: boolean;
  /** The logged-in account's email, or null. */
  email: string | null;
  /** Anyone may create an account (ALLOW_SIGNUP on the server). */
  signupOpen: boolean;
  /** The persona this browser has open, or null when logged out. */
  personaId: string | null;
  /** All personas of the account, oldest first. */
  personas: Persona[];
};
