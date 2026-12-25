import type { MediaQuality } from "./media-quality";
import type { OAuthApp } from "./oauth-app";

export type Config = {
  root: string;
  dataDir: string;
  port: number;
  /** Local server only: run the background jobs (fetch, publish scheduled posts, insights, cleanup). LOCAL_JOBS=off when Cloudflare runs them. */
  localJobs: boolean;
  /** The Graph API version the operator runs on. Customers' third-party keys are never here: they go straight from the
   * persona's encrypted keys to the plugin that declares them (gemini.apiKey is for the local watermark tool only). */
  meta: { version: string };
  /** The operator's app per provider (by plugin id); each persona links its own accounts with it. */
  socialOAuth: Record<string, OAuthApp>;
  /** What the operator typed in each provider's webhook console (by plugin id). Missing: comments arrive by sync. */
  webhooks: Record<string, { verifyToken: string }>;
  gemini: {
    apiKey: string;
    baseUrl?: string;
    gatewayToken?: string;
    textModels: string[];
    limits: Record<string, { rpm: number; rpd: number }>;
  };
  /** MEDIA_BRIDGE_URL: the operator's local bridge to a media tool without an API of its own; null: none. */
  mediaBridgeUrl: string | null;
  /** The persona's choice for generated pictures and clips; each plugin maps it to its own models. */
  media: { quality: MediaQuality };
  /** The owner on the Mac: the local folder of reference images. */
  imageGen?: { refDir: string };
  features: { watermarkGeneralTab: boolean };
  trends: {
    accountPage: number;
    hashtagPage: number;
    accountEveryHours: number; // accounts are quick to read (about 1 s) and matter most, so checked often
    hashtagEveryHours: number;
    accountPriority: number; // account posts rank this many times higher than hashtag posts
  };
  publicMediaBaseUrl: string | null;
  /** The git commit this copy was deployed from (BUILD_COMMIT, set by the CI deploy); null when run by hand. */
  buildCommit: string | null;
  /** Injected at runtime (.env / wrangler secret). Peppers password hashes and keys the encryption of personas' API keys. */
  appSecret: string;
  /** Public address of the app (APP_URL, else PUBLIC_BASE_URL), used in password reset links; null: the request's origin. */
  appUrl: string | null;
  /** Node behind a proxy: the header in which that proxy writes the client's address (CLIENT_IP_HEADER); null: no proxy. */
  clientIpHeader: string | null;
  /** The operator's mail provider (Resend) for password reset emails. Empty: emails go to the server log. */
  mail: { resendApiKey: string; from: string };
  /** ALLOW_SIGNUP (default on): anyone can create an account (a new persona). Off: existing accounts only. */
  signupOpen: boolean;
  /** STORAGE_LIMIT_MB (default 250): the most pictures and videos one account may store, over all its personas. */
  storageLimitBytes: number;
};
