/** The account the persona linked to this plugin through OAuth. */
export interface LinkedAccount {
  /** Whether one is linked with the server's current app (no network call). */
  linked(): Promise<boolean>;
  /** The permissions it gave (no network call); null when none is linked or the provider did not say. */
  scope(): Promise<string | null>;
  /** A valid access token, renewed when near expiry or when `rejected` was turned down; null when none is linked. */
  token(rejected?: string): Promise<{ token: string; expiresAt: number | null } | null>;
}
