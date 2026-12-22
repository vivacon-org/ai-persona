/** What a provider gives after consent. Stored encrypted. */
export type OAuthGrant = {
  accessToken: string;
  /** Empty when the provider has none. */
  refreshToken: string;
  scope: string | null;
  expiresAt: number | null;
  refreshExpiresAt: number | null;
};
