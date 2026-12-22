export type AuthStatus = {
  loggedIn: boolean;
  /** The logged-in account's email, or null. */
  email: string | null;
  /** Anyone may create an account (ALLOW_SIGNUP on the server). */
  signupOpen: boolean;
};
