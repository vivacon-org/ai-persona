/** Codes of an authenticator app (TOTP, RFC 6238: SHA-1, 6 digits, 30 s). */
export interface OneTimeCodes {
  /** A new random secret, in base32 as authenticator apps take it. */
  newSecret(): string;
  /** The time step a code belongs to (now, or one step off for a wrong clock); null for a wrong code. */
  stepOf(secret: string, code: string, now: number): Promise<number | null>;
  newRecoveryCode(): string;
}
