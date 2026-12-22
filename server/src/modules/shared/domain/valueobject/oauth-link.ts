import type { OAuthAccount } from "./oauth-account";
import type { OAuthGrant } from "./oauth-grant";

/** The result of a consent: the grant, the account to start with, and every account it covers. */
export type OAuthLink = { grant: OAuthGrant; account: OAuthAccount; accounts: OAuthAccount[] };
