/** A user's authenticator app. */
export type TwoFactor = {
  userId: string;
  /** Encrypted, bound to the user. */
  secret: string;
  /** Time step of the last accepted code: a code works once. */
  lastStep: number;
  /** Null while the first code was not entered yet: login does not ask for a code. */
  enabledAt: number | null;
};
