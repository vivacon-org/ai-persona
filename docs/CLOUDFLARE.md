# Cloudflare & Solare deployment

See [ARCHITECTURE.md](ARCHITECTURE.md) for the component map and architecture rules. Run Cloudflare commands inside `server/` (and full pre-deploy checks from the repo root with `node scripts/cf-check.mjs`).

## Cloudflare Workers

1. Provision a D1 database, a KV namespace or R2 bucket, and the `ai-persona-fetch` queue matching `server/wrangler.jsonc`.
2. Set `PUBLIC_BASE_URL` to the app's HTTPS origin and set the Meta account and Page IDs in `server/wrangler.jsonc`.
3. Provide `APP_SECRET`, `META_ACCESS_TOKEN`, and `GEMINI_API_KEY` via `cd server && npm run cf:secrets`. Keep `APP_SECRET` consistent when moving an account.
4. Run `cd server && npm run cf:deploy` to build `client/dist/`, apply `server/migrations/` to D1, and deploy the Worker.
   - Run `npm run account -- --remote` for a new account, or `npm run cf:migrate -- --remote` to copy existing local data.
5. Check `/api/health` and `npm run cf:logs`. Set `LOCAL_JOBS=off` in your local `.env` when Cloudflare owns scheduled jobs.

The configured KV media store accepts up to 25 MB per item and cleans up older eligible files. R2 is the alternate media store. Meta fetches published media from `/pub/results/`.

For local verification, run `node scripts/cf-check.mjs` from the repo root or `cd server && npm run cf:dev`.
Install the Git hook with `node scripts/install-git-hooks.mjs` to run the same CI checks before each commit with staged changes.

CI/CD runs automatically via `.github/workflows/ci-cd-cloudflare.yml`.

## Watermark tab on Cloudflare

Cloudflare builds with `CF_BUILD=1` and hides the Watermark tab (`FEATURE_WATERMARK_GENERAL_TAB=false`) because the watermark scripts launch local FFmpeg/FFprobe. Running watermark removal in the cloud requires either a Node.js host (such as Solare below) or a separate compute backend such as Cloudflare Containers.

## Solare (Node.js 22 with watermark)

For deployments that need the Watermark tab and local FFmpeg/FFprobe:

1. Run `node scripts/solare-build.mjs` from the repo root to produce the standalone `dist-solare/` bundle (client + server with watermark enabled).
2. Configure `.env` with `APP_SECRET`, `PUBLIC_BASE_URL` (HTTPS origin so Meta can reach `/pub/results/*`), and provider keys.
3. CI/CD runs via `.github/workflows/ci-cd-solare.yml`.

## Provider keys & limits

API keys and rate limits for **Meta** and **Google Gemini** are configured directly in **Settings → Connections** (or via `.env` / Worker secrets).

Optional TikTok account credentials are configured via environment variables or Worker secrets (see [`.env.example`](../.env.example)).

- **TikTok:** Set `TIKTOK_ACCESS_TOKEN` (with `user.info.basic` and `video.list` scopes) for direct access, or set `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, and `TIKTOK_REFRESH_TOKEN` for automatic renewal. Use **Settings → Connections & Limits → TikTok → Test** to verify the account. Because TikTok user access tokens expire after 24 hours and refresh tokens rotate on use, AI Persona stores rotated refresh credentials encrypted in its database; use separate TikTok grants for local and Cloudflare databases.

For YouTube analytics, enable YouTube Data API v3 and obtain a Google OAuth access token with the https://www.googleapis.com/auth/youtube.readonly scope for the intended channel. Set YOUTUBE_ACCESS_TOKEN in the root .env and restart Node, or run npx wrangler secret put YOUTUBE_ACCESS_TOKEN from server/ for Workers. Use Settings > Connections and limits > YouTube > Test to verify the channel, then refresh YouTube in Dashboard. Hourly sync reads the latest 20 uploads. For automatic renewal, set `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `YOUTUBE_REFRESH_TOKEN` from the same Google OAuth client and channel in the root `.env` or as Worker secrets. With all three set, the access token is optional. The server caches renewed access tokens in memory and retries an unauthorized request once. Restart Node after changing credentials. For daily activity in Details, also enable the YouTube Analytics API and grant `https://www.googleapis.com/auth/yt-analytics.readonly`.

To remove a token-based credential, remove it from `.env` and restart the server, or delete the Worker secret with `wrangler secret delete NAME`.
