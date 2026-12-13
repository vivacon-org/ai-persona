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

## Watermark tab on Cloudflare

Cloudflare hides the **General** tab (`FEATURE_WATERMARK_GENERAL_TAB=false`). **Custom** displays the local-server requirement because the current script launches local FFmpeg; running it in the cloud would require a separate compute backend such as Cloudflare Containers.
