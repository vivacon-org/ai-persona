# Moving AI Persona to Cloudflare (free plan)

The code is ready and was tested on this Mac with Cloudflare's simulator (`wrangler dev`). This is the whole list, from account to first login.
Commands run in `~/ai-persona/web`. Each step can be run again safely.

## 1. Cloudflare account (5 minutes, no credit card)

1. Sign up at https://dash.cloudflare.com/sign-up and confirm the email. The free plan is the default.
2. Open **Workers & Pages** once and pick a **workers.dev subdomain** (e.g. `yourname`).
   The app will live at `https://ai-persona.yourname.workers.dev`.

## 2. Let wrangler use the account (pick one)

- **Browser login** (simplest): `npx wrangler login`, click **Allow**. Log out later with `npx wrangler logout`.
- **API token**: My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**, add **D1 Edit** and **Queues Edit**.
  Put `CLOUDFLARE_API_TOKEN=…` and `CLOUDFLARE_ACCOUNT_ID=…` in `~/ai-persona/.env` (never in the chat), and run the commands below
  inside `(set -a; . ../.env; set +a; npm run …)`.

## 3. Create the storage (once)

    npx wrangler d1 create ai-persona                       # copy the database_id it prints into wrangler.jsonc
    npx wrangler kv namespace create ai-persona-media       # copy the id into wrangler.jsonc → kv_namespaces (MEDIA_KV)
    npx wrangler queues create ai-persona-fetch

Flow images go to **one** store, chosen in `wrangler.jsonc`:
- **KV** (the default now; no card needed): 1 GB, 1,000 writes a day, 25 MB per image. Every image is deleted after
  5 days (`KV_MAX_AGE_DAYS`, hourly cleanup), unless a post that is not published yet uses it. Published posts keep their
  copy on Instagram/Facebook. A new image can take up to about a minute to reach every Cloudflare location, so a publish
  in the same minute as the upload may fail once; the retry works.
- **R2**: 10 GB, images kept. Turn R2 on in the dashboard (it may ask for a card), `npx wrangler r2 bucket create ai-persona-media`,
  then in `wrangler.jsonc` comment out `kv_namespaces` and turn on `r2_buckets`, deploy, and run `cf:migrate` again for the images.

## 4. Secrets and first deploy

    npm run cf:secrets      # APP_SECRET, GEMINI_API_KEY, META_ACCESS_TOKEN from .env → Worker secrets (never shown)
    npm run cf:deploy       # builds the client, applies new migrations to D1, deploys

Then:
1. Put the app's address in `wrangler.jsonc` → `"PUBLIC_BASE_URL": "https://ai-persona.yourname.workers.dev"` and run `npm run cf:deploy` again.
   (Crons need it to give Meta public image links.)
2. Open the address. `cf:deploy` already made the tables (`wrangler d1 migrations apply` with the files in `migrations/`). You see the login page saying there is no account yet.

## 5. Data and login

    npm run cf:migrate -- --remote   # local database → D1, Flow images → KV or R2, then it compares the row counts
    npm run account -- --remote      # the login (typed in the terminal, hashed on the Mac)

`cf:migrate` does not copy the login, the log, or the lockout and Meta usage state. Keep APP_SECRET the same on both sides:
the password hash depends on it.

## 6. Check

- Open the address and log in. Settings → Logs shows "Hourly: …" lines after the next full hour.
- `https://…/api/health` answers `{"ok":true,"runtime":"cloudflare"}` without login (for an uptime check).
- Live logs: `npm run cf:logs`. Older logs: dashboard → Workers & Pages → ai-persona → **Logs** (7 days).
- Stop the Mac server (`launchctl unload …`, see `scripts/install-server.sh`) so both do not fetch and publish at the same time.

## Automatic checks and deploy (GitHub Actions)

`.github/workflows/ci-cd.yml`:
- **Every pull request** (and push to main): `npm ci`, types, unit tests, Worker tests. `main` only accepts a pull request whose `check` passed.
- **Push to main** (a merged pull request): after `check`, the `deploy` job runs at once (the **production** environment only allows main),
  then runs `npm run cf:deploy` (build, new D1 migrations, deploy) and checks `/api/health`. One deploy at a time.
- Repository secrets: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (My Profile → API Tokens → "Edit Cloudflare Workers"
  template, plus D1 Edit, Workers KV Storage Edit, Queues Edit; this account only). Set the token with `gh secret set CLOUDFLARE_API_TOKEN`.
- New migrations are applied to D1 by the deploy as soon as the pull request is merged: read them in the pull request before merging.
- `npm run cf:deploy` from your machine still works for an urgent fix.

## Free plan: limits and what we use

| Free plan limit | We use (estimate) | Why it fits |
|---|---|---|
| 100,000 requests / day | about 2,000 (1,440 every-minute crons + your clicks) | |
| **10 ms CPU** per request, cron or queue run | login about 1.5 ms (20,000 hash rounds); other calls a few ms | waiting for Meta, Gemini or D1 does not count as CPU |
| 50 outside requests per run | one source per queue message (2–3 Meta calls); a 10-image carousel about 20 | each source is its own run, never all in one |
| 5 cron triggers | 2 (hourly, every minute) | |
| Queues 10,000 operations / day | about 1,000 (3 per message) | |
| D1: 5 GB, 5 M rows read, 100,000 rows written / day | a few thousand writes (posts, counts, logs) | old trend posts and logs are pruned every hour |
| KV: 1 GB, 1,000 writes and 1,000 deletes / day | up to 15 images a day of 10 MB at most: 150 MB a day | every image is deleted after 5 days, so at most about 750 MB |
| R2 (if used instead): 10 GB | the same | discarded images are deleted after 7 days; the rest are kept |
| Workers Logs: 200,000 lines / day, kept 7 days | about 3,000 | |
| Static files | free and unlimited | |

Trends list CPU, measured on this Mac (same V8 engine, SQLite time left out, warm; 2026-12-10). Snapshots are trimmed to what the
ranking uses (migration 0007, `addSnapshot`), so the cost follows the number of posts in the last 45 days, not the fetch count:

| Posts in 45 days (about) | Trends list CPU |
|---|---|
| 135 (3 accounts) | 0.3 ms |
| 450 (10 accounts) | 1 ms |
| 900 (20 accounts) | 2 ms |
| 2,000 | 4–5 ms |
| 5,000 | 8–20 ms: too much; then rank at fetch time and page the list |

Local workerd does not enforce the CPU limit, so `wrangler dev` never shows "exceeded CPU". After deploying, check real CPU time in
dashboard → Workers & Pages → ai-persona → Metrics.

## Optional: second lock with Cloudflare Access

The app has its own login. Zero Trust → Access (free up to 50 users) can add a second one: one application for the whole site,
policy "only your email", and a **Bypass** rule for `/pub/*` so Meta can still download images.

## Local test of the Cloudflare version (no account needed)

    npm run test:worker                               # automatic: the built Worker in workerd, local D1/R2/queue, no network
    npm run cf:dev                                    # simulator on http://localhost:8788 with a test APP_SECRET
    npm run cf:migrate -- --local                     # copies your Mac data into the simulator
    APP_SECRET=local-test-only npm run account -- --local
