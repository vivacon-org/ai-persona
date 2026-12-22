import type { SocialProvider } from "@/modules/settings";

/** A "Connect" button: the customer links an account with the operator's app (OAuth 2.0 authorization code). */
export type PluginOAuth = {
  /** The OAuth engine's provider (authorize and token URLs, scopes, renewal rules). */
  provider: SocialProvider;
  /** Shown under the Connect button: what linking does, and the alternative of pasting keys. */
  hint: string;
};
