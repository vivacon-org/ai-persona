# Cloudflare deployment

See [ARCHITECTURE.md](ARCHITECTURE.md) for the component map and architecture rules. Run Cloudflare commands inside `server/` (and full pre-deploy checks from the repo root with `node scripts/cf-check.mjs`).

## Main app

1. Provision a D1 database, a KV namespace or R2 bucket, and the `ai-persona-fetch` queue matching `server/wrangler.jsonc`.
2. Set `PUBLIC_BASE_URL` to the app's HTTPS origin and set the Meta account and Page IDs in `server/wrangler.jsonc`.
3. Provide `APP_SECRET`, `META_ACCESS_TOKEN`, and `GEMINI_API_KEY` via `cd server && npm run cf:secrets`. Keep `APP_SECRET` consistent when moving an account.
4. Run `cd server && npm run cf:deploy` to build `client/dist/`, apply `server/migrations/` to D1, and deploy the Worker.
   - Run `npm run account -- --remote` for a new account, or `npm run cf:migrate -- --remote` to copy existing local data.
5. Check `/api/health` and `npm run cf:logs`. Set `LOCAL_JOBS=off` in your local `.env` when Cloudflare owns scheduled jobs.

The configured KV media store accepts up to 25 MB per item and cleans up older eligible files. R2 is the alternate media store. Meta fetches published media from `/pub/results/`.

For local verification, run `node scripts/cf-check.mjs` from the repo root or `cd server && npm run cf:dev`.
Install the Git hook with `node scripts/install-git-hooks.mjs` to run the same CI checks before each commit with staged changes.

## Watermark tab on Cloudflare

Cloudflare hides the **General** tab (`FEATURE_WATERMARK_GENERAL_TAB=false`). **Custom** displays the local-server requirement because the current script launches local FFmpeg; running it in the cloud would require a separate compute backend such as Cloudflare Containers.

## Link YouTube and TikTok accounts

### Use a refresh token

1. Enable **YouTube Data API v3** in Google Cloud. For YouTube account management, obtain a refresh token with the `https://www.googleapis.com/auth/youtube` scope. In **Google Auth Platform → Data Access**, add that scope. Use your own OAuth client in Google OAuth Playground, authorize the scope, and exchange the authorization code for a fresh token. For TikTok, obtain a v2 user refresh token with `user.info.basic` from an authorization completed with your TikTok app. [YouTube OAuth scopes](https://developers.google.com/youtube/data/guides/authentication#api-scopes) · [Google OAuth Playground](https://developers.google.com/oauthplayground/) · [TikTok user tokens](https://developers.tiktok.com/docs/en/oauth-get-a-user-access-token)
2. Set the matching client ID or key, client secret, and `YOUTUBE_REFRESH_TOKEN` or `TIKTOK_REFRESH_TOKEN` from [the environment template](../.env.example). Restart the local server after updating `.env`, or set these as Worker secrets for Cloudflare. A configured refresh token selects token mode for that provider.
3. In **Settings → Social accounts**, click **Verify token**. AI Persona exchanges the token on the server and displays the channel or profile name. When TikTok rotates the refresh token, AI Persona stores the replacement encrypted in its database. Use separate TikTok grants for local and Cloudflare databases because rotation invalidates the previous token. [TikTok refresh tokens](https://developers.tiktok.com/docs/en/oauth-refresh-a-user-access-token)

To remove a token-based connection, remove its refresh token from `.env` and restart the local server, or delete the Worker secret with `wrangler secret delete NAME`. Then use **Remove link** in Settings.

### Use provider sign-in

1. In Google Cloud, enable **YouTube Data API v3** and create a **Web application** OAuth client. Register `https://your-app.example/api/connections/youtube/callback` as an authorized redirect URI. Add the Google account as a test user if your consent screen is in Testing. For local Google sign-in, you can register `http://localhost:8787/api/connections/youtube/callback`. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
2. In TikTok for Developers, add **Login Kit** for Web, enable `user.info.basic`, and register `https://your-app.example/api/connections/tiktok/callback`. TikTok requires an HTTPS callback. Use the app's HTTPS origin for this flow. [TikTok Login Kit for Web](https://developers.tiktok.com/docs/en/login-kit-web)
3. Set the client ID or key and client secret from [the environment template](../.env.example). Set `YOUTUBE_REDIRECT_URI` or `TIKTOK_REDIRECT_URI` to the exact callback URL you registered. Restart the local server after editing `.env`. For an existing Cloudflare deployment that includes account linking, upload the settings from the project directory with `cd server` followed by `npm run cf:secrets`.
4. Sign in to AI Persona at the callback's origin. Open **Settings → Social accounts**, choose **Connect**, and authorize the channel or account. Settings shows the account name returned by the provider.

The app links one account per provider. Built-in Google sign-in requests YouTube account management access. TikTok sign-in requests basic profile access. **Remove link** deletes the stored link and credentials from AI Persona. You can also revoke the app's access in the provider's account settings.
