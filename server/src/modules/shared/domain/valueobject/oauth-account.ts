/** One account the user may use after consent. */
export type OAuthAccount = {
  id: string;
  name: string;
  /** Saved as the persona's own keys while this account is the one in use (null removes a key). */
  keys?: Record<string, string | null>;
  /** The ids this account's webhook events carry. */
  webhookIds?: string[];
};
