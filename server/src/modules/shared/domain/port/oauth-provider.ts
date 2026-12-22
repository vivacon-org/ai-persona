import type { OAuthAccount } from "@/modules/shared/domain/valueobject/oauth-account";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import type { OAuthLink } from "@/modules/shared/domain/valueobject/oauth-link";

/**
 * How one provider lets a user delegate access (OAuth 2.0 authorization code). The engine (SocialOAuth) owns state,
 * locks, encryption and storage; the provider only knows its own URLs, permissions and answers.
 */
export interface OAuthProvider {
  /** Also the URL segment and the key of the operator's app in the config. */
  readonly id: string;
  readonly name: string;
  /** Whether this callback needs a PKCE verifier. */
  usesPkce(callback: URL): boolean;
  /** The consent page. */
  authorizeUrl(context: OAuthContext, state: string, verifier: string | null): Promise<string>;
  connect(context: OAuthContext, code: string, verifier: string | null): Promise<OAuthLink>;
  /** For grants that expire. Without it the grant is only checked once a day. */
  readonly renewal?: {
    due(grant: OAuthGrant, now: number): boolean;
    renew(context: OAuthContext, grant: OAuthGrant): Promise<OAuthGrant>;
  };
  /** For grants that do not expire: throws ProviderRejectedError when the user revoked it. False: nothing to check. */
  check?(context: OAuthContext): Promise<boolean>;
  /** For consents that cover several accounts: what the user can switch between. */
  accounts?(context: OAuthContext, grant: OAuthGrant): Promise<OAuthAccount[]>;
  /** Asks the provider to push this account's events; throws when it refuses. */
  subscribe?(context: OAuthContext, account: OAuthAccount): Promise<void>;
  /** The persona keys a linked account fills in, cleared on disconnect. */
  readonly accountKeys?: readonly string[];
}
