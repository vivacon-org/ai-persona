export type Config = {
  root: string;
  dataDir: string;
  port: number;
  /** Local server only: run the background jobs (fetch, publish scheduled posts, insights, cleanup). LOCAL_JOBS=off when Cloudflare runs them. */
  localJobs: boolean;
  /** Third-party keys (meta, youtube, gemini.apiKey, imageGen keys) are never read from the environment: they are
   * each tenant's own, filled in by tenantConfig from its encrypted keys (Settings → Connections). */
  meta: { token: string; igUserId: string; pageId: string; version: string };
  youtube: { token: string; clientId?: string; clientSecret?: string; refreshToken?: string };
  socialOAuth: {
    /** The operator's TikTok app; each tenant links its own TikTok account with it (OAuth). */
    tiktok: { clientId: string; clientSecret: string; redirectUri: string };
    /** The operator's Google OAuth client; each tenant links its own YouTube channel with it (read-only). */
    youtube: { clientId: string; clientSecret: string; redirectUri: string };
    /** The operator's Meta app (Facebook Login for Business); each tenant links its own Facebook Page and Instagram. */
    meta: { clientId: string; clientSecret: string; redirectUri: string; loginConfigId?: string };
  };
  /** What the operator typed in each provider's webhook console. Empty: webhooks are off and comments arrive by sync. */
  webhooks: { meta: { verifyToken: string } };
  gemini: {
    apiKey: string;
    baseUrl?: string;
    gatewayToken?: string;
    textModels: string[];
    limits: Record<string, { rpm: number; rpd: number }>;
  };
  /** The tenant's Cloudflare Workers AI keys (REST) and, for the owner on the Mac, the local folder of reference images. */
  imageGen?: { accountId: string; apiToken: string; refDir: string };
  features: { watermarkGeneralTab: boolean };
  trends: {
    accountPage: number;
    hashtagPage: number;
    accountEveryHours: number; // accounts: cheap at Meta (about 1 s) and they matter most, so checked often
    hashtagEveryHours: number;
    accountPriority: number; // account posts rank this many times higher than hashtag posts
  };
  publicMediaBaseUrl: string | null;
  /** The git commit this copy was deployed from (BUILD_COMMIT, set by the CI deploy); null when run by hand. */
  buildCommit: string | null;
  /** Injected at runtime (.env / wrangler secret). Peppers password hashes and keys the encryption of tenants' API keys. */
  appSecret: string;
  /** Public address of the app (APP_URL, else PUBLIC_BASE_URL), used in password reset links; null: the request's origin. */
  appUrl: string | null;
  /** The operator's mail provider (Resend) for password reset emails. Empty: emails go to the server log. */
  mail: { resendApiKey: string; from: string };
  /** ALLOW_SIGNUP (default on): anyone can create an account (a new tenant). Off: existing accounts only. */
  signupOpen: boolean;
};
