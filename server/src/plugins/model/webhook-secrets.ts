/** The operator's secrets for one provider's webhook. */
export type WebhookSecrets = {
  /** Signs every event (Meta: the app secret). */
  signingSecret: string;
  /** Typed in the provider's console and repeated in its handshake. */
  verifyToken: string;
};
