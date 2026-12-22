/** Random tokens, token hashes and password hashing (WebCrypto, so the same on Node and Workers). */
export interface AuthCrypto {
  /** A new random id such as "t_..." or "u_...". */
  newId(prefix: string): string;
  /** A new random token for a cookie or an email link (256 bits). */
  newToken(): string;
  /** SHA-256 of a token: what is stored instead of the token. */
  hashToken(token: string): Promise<string>;
  hashPassword(password: string): Promise<string>;
  /** rehash: the hash should be replaced (older format or other rounds). */
  verifyPassword(password: string, stored: string): Promise<{ ok: boolean; rehash: boolean }>;
}
