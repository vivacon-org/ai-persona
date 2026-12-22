/** An account linked through OAuth with the server's app (GET /api/connections). */
export type SocialConnection = {
  provider: string;
  configured: boolean;
  canRemove: boolean;
  account: { id: string; name: string } | null;
  /** The accounts this sign-in can use, when there is more than one to pick from. */
  choices?: { id: string; name: string }[];
  callbackUrl: string | null;
  error: string | null;
};
