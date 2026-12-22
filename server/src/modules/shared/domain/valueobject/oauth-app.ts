/** The operator's app at one provider; every persona links its own account with it. */
export type OAuthApp = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** A consent setup saved at the provider, used instead of the list of permissions. */
  loginConfigId?: string;
};
