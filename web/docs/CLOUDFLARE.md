# Cloudflare deployment

See the [deployment architecture](ARCHITECTURE.md) for the component map and data flows. Run commands in `web/`.

## Main app

1. Provision a D1 database, a KV namespace or R2 bucket, and the `ai-persona-fetch` queue. Match the bindings in `wrangler.jsonc`.
2. Set `PUBLIC_BASE_URL` to the app's HTTPS origin. Set the Meta account and Page IDs in the same config.
3. Provide `APP_SECRET`, `META_ACCESS_TOKEN` and `GEMINI_API_KEY` via `npm run cf:secrets`. Keep `APP_SECRET` consistent when moving an account.
4. Run `npm run cf:deploy` to build static assets, apply D1 migrations and deploy. Run `npm run account -- --remote` for a new account or `npm run cf:migrate -- --remote` to copy existing application data.
5. Check `/api/health` and `npm run cf:logs`. Use `LOCAL_JOBS=off` on a local copy when Cloudflare owns scheduled work.

The configured KV media store accepts up to 25 MB per item and cleans up older eligible files. R2 is the alternate media store. Meta fetches published media from the Worker's public `/pub/results/` route. If using Cloudflare Access, let Meta reach that route. GitHub Actions builds, tests and deploys the main Worker from `main`.

For local verification, run `npm run test:worker` or `npm run cf:dev`. Use Cloudflare Workers metrics to compare actual **CPU time** before and after batching trend writes. The app's timing logs report **wall time**. [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Cloudflare Queues limits](https://developers.cloudflare.com/queues/platform/limits/)

## Watermark repair

The authenticated `POST /api/watermark/repair` endpoint accepts an RGBA patch with a one-pixel border. The Worker interpolates pixels from the border and returns the patch without storing media. This works best for small visible overlays on smooth backgrounds.

The Cloudflare app hides the General tab with `FEATURE_WATERMARK_GENERAL_TAB=false`. Custom displays the local-server requirement until a video processor is connected. The current script launches native FFmpeg, so a Cloudflare-hosted version needs a separate compute backend such as Cloudflare Containers on Workers Paid. [Workers Node.js compatibility](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable_nodejs_child_process_module) · [Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/)
