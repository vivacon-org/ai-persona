import type { OAuthApp } from "./oauth-app";

/** What the engine hands a provider on each call. */
export type OAuthContext = {
  app: OAuthApp;
  fetcher: typeof fetch;
  /** The operator set this provider's webhook up, so the consent should also ask for what it needs. */
  webhooksOn: boolean;
  /** The persona's saved keys. */
  keys: Readonly<Partial<Record<string, string>>>;
};
