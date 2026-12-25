# Deployment: Cloudflare and Node.js hosts

See [ARCHITECTURE.md](ARCHITECTURE.md) for the component map and architecture rules. Run `npm run check` from the repo root before deploying. `npm run cf:deploy` works from the repo root; the other Cloudflare commands below run inside `server/`.

## Cloudflare Workers

1. Provision a D1 database, a KV namespace or R2 bucket, and the `ai-persona-fetch` queue matching `server/wrangler.jsonc`.
2. Set `PUBLIC_BASE_URL` (and `APP_URL`, if the app is served on another origin) to the app's HTTPS origin in `server/wrangler.jsonc`. Without one of them, password reset is refused outside localhost and OAuth callbacks have no address.
3. Provide the server's own secrets via `cd server && npm run cf:secrets` (`APP_SECRET`, and optionally `RESEND_API_KEY`, `CF_AIG_TOKEN`, `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` / `TIKTOK_REDIRECT_URI`, `YOUTUBE_OAUTH_CLIENT_ID` / `YOUTUBE_OAUTH_CLIENT_SECRET` / `YOUTUBE_REDIRECT_URI`, `META_APP_ID` / `META_APP_SECRET` / `META_REDIRECT_URI` / `META_LOGIN_CONFIG_ID` / `META_WEBHOOK_VERIFY_TOKEN`; any other plugin uses `OAUTH_<ID>_CLIENT_ID` / `OAUTH_<ID>_CLIENT_SECRET` / `WEBHOOK_<ID>_VERIFY_TOKEN`). Third-party API keys are never set on the server: every user, the owner included, enters their own in Settings. Keep `APP_SECRET` the same forever: it encrypts every user's API keys and peppers every password, so changing it means everyone enters their keys again and resets their password.
   - Accounts: set `APP_URL` (the origin used in password reset links; defaults to `PUBLIC_BASE_URL`), and for reset emails `RESEND_API_KEY` (secret) and `MAIL_FROM` (for example `AI Persona <no-reply@example.com>`). Without Resend nobody can reset a password by email (set the owner's with `npm run account -- --remote`). Set `ALLOW_SIGNUP=false` to close sign-up. `STORAGE_LIMIT_MB` (250) is what one account may store.
4. Run `npm run cf:deploy` to build `client/dist/`, apply `server/migrations/` to D1, and deploy the Worker.
   - Run `npm run account -- --remote` to set the owner account (it owns the data from before multi-tenancy), or `npm run cf:migrate -- --remote` to copy existing local data. Other people create their own account on the login page.
5. Check `/api/health` and `npm run cf:logs`. Set `LOCAL_JOBS=off` in your local `.env` when Cloudflare owns scheduled jobs.

### Upgrading an existing single-user deployment to accounts (migration 0024)

Migration 0024 is one-way: it rebuilds every table with `tenant_id` (called `persona_id` since 0030). `cf:deploy` applies it before the new Worker is live, and the old Worker cannot write to the new tables, so plan a short maintenance window:

1. Back up D1: `npx wrangler d1 export ai-persona --remote --output backup-before-0024.sql` (D1 Time Travel can also restore to a point in time).
2. Note the scheduled posts due in the next hour; they can fail until step 5 is done.
3. Run `npm run cf:deploy`. If the deploy step fails after the migration, rerun it at once (the old Worker is broken on the new schema).
4. Log in as the owner. The old single login becomes the owner account (its email; `owner@localhost` if it never had one: set a real one with `npm run account -- --remote`).
5. Enter the owner's Meta, Gemini, YouTube and Cloudflare keys in **Settings → Connections** (or **Connect** them). Keys in `.env` / Worker secrets are no longer read, and old `META_*`, `GEMINI_API_KEY`, `YOUTUBE_*`, `CLOUDFLARE_API_TOKEN` secrets can be deleted with `npx wrangler secret delete <NAME>`.

### Upgrading past migration 0030 (tenant is now persona)

Migration 0030 renames tables and columns and rewrites no row. The version before it cannot read the renamed tables, so deploy in a quiet minute with no post due, and rerun `npm run cf:deploy` at once if it stops after the migration. Going back to an older version needs the database from before: export it first as in step 1 above.

On a Node.js host the new version applies the migration when it starts, all or nothing. Stop the old version first, copy `web-data/app.sqlite` together with any `app.sqlite-wal` and `app.sqlite-shm` beside it, then start the new one.

The configured KV media store accepts up to 25 MB per item and cleans up older eligible files. R2 is the alternate media store. Meta fetches published media from `/pub/results/`.

For local verification, run `npm run check` or `npm run cf:dev` from the repo root.
`npm run setup` installs the Git hook, which runs lint, format and type checks before each commit with staged changes.

CI/CD runs automatically via `.github/workflows/ci-cd-cloudflare.yml`.

## Watermark tab on Cloudflare

Cloudflare builds with `CF_BUILD=1` and hides the Watermark tab (`FEATURE_WATERMARK_GENERAL_TAB=false`) because the watermark scripts launch local FFmpeg/FFprobe. Running watermark removal in the cloud requires either a Node.js host (Solare or a VM, below) or a separate compute backend such as Cloudflare Containers.

## Node.js hosts: Solare or a VM (with watermark)

A Node.js host keeps the Watermark tab (it needs FFmpeg/FFprobe on the host). Every host runs the same bundle:

1. `npm run node:build` from the repo root writes `dist-node/`: the server (`index.js`, `watermark-local.js`), `client/dist`, `migrations/` and a `package.json` without dev dependencies.
2. On the host, in the app folder: `npm ci --omit=dev`, then `node index.js` (Node.js 24). New migrations are applied to the SQLite database at start. Data stays next to it in `web-data/`, logs in `logs/`.
3. Configuration: `APP_SECRET` (never change it), `PUBLIC_BASE_URL` (HTTPS origin, so Meta can fetch `/pub/results/*`) and the operator settings listed under Cloudflare above, either in a `.env` next to `index.js` or as environment variables. `WEB_HOST=0.0.0.0` listens on every interface; `WEB_PORT` sets the port. Users enter their API keys in Settings.

**Solare:** `.github/workflows/ci-cd-solare.yml` builds the bundle, uploads it by SFTP and restarts the container when `DEPLOY_PROVIDER` is `solare` or `both`. Only `main` is deployed, also with "Run workflow". App secrets are set in the Solare panel (Startup tab).

The workflow needs the server's SSH host key as the repository secret `SOLARE_SFTP_HOST_KEY`, and stops without it. Print it with `ssh-keyscan -p 2022 <host>`, compare its fingerprint (`ssh-keyscan -p 2022 <host> | ssh-keygen -lf -`) with the one your SFTP program shows or Solare tells you, and paste the lines into the secret. Do it again when Solare moves the server.

**Oracle VM (or any Linux VM):** install Node.js 24 and FFmpeg, then copy the bundle over without touching the data:

```sh
npm run node:build
rsync -a --delete --exclude .env --exclude web-data --exclude logs --exclude node_modules dist-node/ user@vm:/opt/ai-persona/
ssh user@vm 'cd /opt/ai-persona && npm ci --omit=dev && sudo systemctl restart ai-persona'
```

A systemd unit keeps it running and restarts it after a crash or reboot (`/etc/systemd/system/ai-persona.service`, then `sudo systemctl enable --now ai-persona`):

```ini
[Unit]
Description=AI Persona
After=network-online.target

[Service]
WorkingDirectory=/opt/ai-persona
ExecStart=/usr/bin/node index.js
Restart=always
User=ai-persona

[Install]
WantedBy=multi-user.target
```

Put HTTPS in front of it (Caddy or nginx), or set `TLS_CERT_PATH` and `TLS_KEY_PATH` in `.env`. Check `/api/health` after each deploy.

## Provider keys & limits

Each user enters their own **Meta**, **YouTube**, **Google Gemini** and **Cloudflare Workers AI** keys in **Settings → Connections**. They are stored encrypted in the database (`persona_keys`) and only the last 4 characters are shown. The server never reads these keys from `.env` or Worker secrets.

**Meta** (Instagram + Facebook Page) can be linked with Facebook Login for Business: in the operator's Meta app (developers.facebook.com → My Apps), add the Facebook Login for Business product, add `…/api/connections/meta/callback` to the valid OAuth redirect URIs, and set `META_APP_ID` and `META_APP_SECRET` (App settings → Basic) and `META_REDIRECT_URI`. For a "Business" type app, also create a Login configuration with the permissions below and set `META_LOGIN_CONFIG_ID`. Each user clicks **Connect** under Meta in Settings and picks their Facebook Page; the Page token (it does not expire), Page ID and the linked Instagram business account ID are saved as that user's encrypted Meta keys, and a user who manages several Pages can switch between them. Permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `read_insights`, `business_management`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`. While the app is in development mode only people with a role on it (admin, developer, tester) can connect; anyone else needs App Review of each permission and Business Verification. Hashtag search for Trends also needs the Instagram Public Content Access feature. Users can still paste their own Meta token and IDs instead. Posts go to the Facebook Page: no Meta API publishes to a personal profile.

**Instant comments (Meta webhooks, optional).** Without this the Inbox checks for comments every hour.

1. Set `META_WEBHOOK_VERIFY_TOKEN` to any long random text, together with `META_APP_ID` and `META_APP_SECRET`, and restart or deploy. The endpoint is 404 until then, so Meta's "Verify and save" fails before this step.
2. In the Meta app's Webhooks settings use the address shown under Meta in Settings → Connections (`…/api/webhooks/meta`) and the same token. Subscribe **Instagram** to `comments` and `mentions`, and **Page** to `feed`.
3. Setting the token also makes **Connect** ask for `instagram_manage_comments`, `pages_manage_metadata`, `pages_read_user_content` and `pages_manage_engagement`. Add them to the app first (and to the Login configuration when `META_LOGIN_CONFIG_ID` is set).
4. Users linked earlier press **Reconnect** once to grant them.

Meta sends Instagram `comments` only to a published app with Advanced Access and Business Verification, and only for public accounts. The address needs HTTPS with a real certificate; Meta's documentation says nothing about ports other than 443, so test a custom port with "Verify and save".

**TikTok** uses OAuth: the server holds the app's TikTok developer app (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` ending in `/api/connections/tiktok/callback`, see [`.env.example`](../.env.example)), and each user links their own TikTok account with **Connect** in Settings (scopes `user.info.basic` and `video.list`). A user can instead paste their own TikTok access token under TikTok in Settings → Connections and check it with **Test**; it expires after 24 hours, so linking is preferred. For local testing, a loopback callback such as `http://localhost:8787/api/connections/tiktok/callback` works: TikTok treats it as a Desktop app and the server adds the PKCE challenge it requires.

**OAuth callbacks and token renewal.** Each provider sends the user back to `APP_URL/api/connections/<tiktok|youtube|meta>/callback` (a `*_REDIRECT_URI` overrides one); Settings shows the URL to register while a provider is not set up. The callback checks a signed, 10-minute state cookie bound to the user's session, exchanges the code for tokens and stores them encrypted in that user's data. Every hour, per user, the server renews linked tokens before they expire: TikTok when its day-long access token has under 2 hours left (saving the rotated refresh token), Google once a day (Google drops refresh tokens unused for 6 months), and it checks the Meta Page token once a day. A grant the provider turns down is shown in Settings as "Reconnect"; network errors are retried the next hour. Google refresh tokens of an OAuth app still in "Testing" status expire after 7 days regardless, so publish the consent screen before real use.

- **TikTok:** the app needs the `user.info.basic` and `video.list` scopes. The user's grant is stored encrypted in their own data, and the rotated refresh token is saved after every renewal.

**YouTube** can be linked the same way: create one Google OAuth client (type "Web application") in a Google Cloud project with YouTube Data API v3 and YouTube Analytics API enabled, add the redirect URI `…/api/connections/youtube/callback`, and set `YOUTUBE_OAUTH_CLIENT_ID`, `YOUTUBE_OAUTH_CLIENT_SECRET` and `YOUTUBE_REDIRECT_URI` (HTTPS, or `http://localhost` for local use). Each user then clicks **Connect** under YouTube in Settings. The app asks for the read-only `youtube.readonly` and `yt-analytics.readonly` scopes and for `youtube.upload`, so it can post Shorts; a channel linked before must be connected again to upload. Google treats them as sensitive, so until the OAuth consent screen is verified only listed test users (100 at most) can link, and they see an "unverified app" warning. The YouTube Data API quota (10,000 units a day by default) is shared by every user of the client; uploads count apart, 100 a day for the whole client. A user's own pasted YouTube credentials (access token, or client ID + secret + refresh token) take precedence over a linked channel. Use **Test** under YouTube in Settings → Connections to verify the channel, then refresh YouTube in Dashboard.

Without a linked channel, a user can paste their own credentials instead: an access token with the `youtube.readonly` scope (and `yt-analytics.readonly` for daily activity in Details), or, for automatic renewal, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `YOUTUBE_REFRESH_TOKEN` from their own Google OAuth client. Hourly sync reads the latest 20 uploads. The server caches access tokens in memory and retries an unauthorized request once.

**Autopilot.** It uses the same queue: one message per step (idea, picture, check, clip, post). A picture from Gemini arrives as base64, and decoding several megabytes can pass the free plan's 10 ms of CPU, which stops the step. Use Workers Paid for Autopilot with Gemini pictures or videos, or make pictures with Workers AI. This was not measured on a real Worker yet: check `npm run cf:logs` after the first posts.

**Gemini pictures and videos** need a Gemini key with billing turned on. These calls go straight to Google, not through AI Gateway. The app stops at 60 pictures and 10 clips a day per account (`GEMINI_IMAGES_PER_DAY`, `GEMINI_VIDEOS_PER_DAY`).

To remove a key, use Remove next to it in Settings.
