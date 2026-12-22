export type Config = {
  root: string;
  dataDir: string;
  port: number;
  /** Local server only: run the background jobs (fetch, publish scheduled posts, insights, cleanup). LOCAL_JOBS=off when Cloudflare runs them. */
  localJobs: boolean;
  meta: { token: string; igUserId: string; pageId: string; version: string };
  youtube: { token: string; clientId?: string; clientSecret?: string; refreshToken?: string };
  socialOAuth: {
    tiktok: { accessToken: string; clientId: string; clientSecret: string; redirectUri: string; refreshToken: string };
  };
  gemini: {
    apiKey: string;
    baseUrl?: string;
    gatewayToken?: string;
    textModels: string[];
    limits: Record<string, { rpm: number; rpd: number }>;
  };
  antigravity: { apiKey: string };
  /** Cloudflare Workers AI over REST (local server only; the Worker uses its AI binding) and the local folder of reference images. */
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
  /** Injected at runtime (.env / wrangler secret). Peppers the password hash and signs login cookies. */
  appSecret: string;
};
