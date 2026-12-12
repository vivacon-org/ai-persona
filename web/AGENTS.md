# Notes for agents working on this code

Start with `docs/ARCHITECTURE.md` (what the app does, diagrams, roadmap), then `docs/CLOUDFLARE.md` (deploy).

## Rules
- **Secrets**: never print, cat or copy `~/ai-persona/.env` or any token. A command may load it inside one command only.
- **Real accounts**: never publish to the real Instagram / Facebook account, and never deploy, without the owner's yes.
- **Quotas**: tests must not use the network (`test/no-network.ts` enforces it). Don't run live Gemini or Meta calls in loops.
  Meta allows 30 different hashtags per 7 days: don't search new hashtags just to try something.
- **Instagram content**: store links only, never image files of other people's posts. Prompts never describe the face or identity of the person in a reference post.
- **Layers**: `src/domain` has no I/O and no Node or Cloudflare imports. New services go behind a port in `ports.ts` with an adapter in `src/infra`, wired in `src/server/build.ts`.
- **Database**: tables change only through a new file in `migrations/` (`npx wrangler d1 migrations create ai-persona <name>`); never edit an applied one. The Mac applies them at start, wrangler applies them to D1 in `cf:deploy`/`cf:dev`; the Worker never changes tables. SQL must work on both SQLite and D1.
- **Sorting**: every sort has a final tie-breaker (id).
- **Growth**: a new table that gains rows over time needs a prune in `housekeeping` (`RETENTION_DAYS` in `src/server/build.ts`) or a trim on write.
- **Workers**: don't pass the global `fetch` as a value (Workers throw "Illegal invocation"); wrap it.

## Commands (in this folder)
    npm test            # unit tests
    npm run test:worker # the built Worker in workerd (local D1, R2, queue, crons), no network
    npx tsc --noEmit    # types
    npx vite build      # client into dist/
    npm start           # local server on http://localhost:8787
    npm run cf:dev      # Cloudflare simulator with a test APP_SECRET (no secrets file needed)

After a code change, rebuild the client and restart the server.

## Added 2026-12-10
- Auto-publishing checks the selected format in `src/domain/services/post-rules.ts`. Feed photos use JPEG, the feed aspect-ratio limits and an 8 MB cap. Reels, Stories and carousels use format-specific rules. Manual posting is never blocked.
- A retry must never post again to a platform that already worked (`publish` keeps ok results).
- Insights need the `instagram_manage_insights` permission on the Meta token. Readings happen 1 h, 1 day, 3 days, 7 days after a post (`collectMetrics`, hourly).
- Tabs stay mounted and get `active`; reload data when `active` turns true, not on mount only.

- Login + API keys: src/server/auth.ts, src/infra/secrets.ts. Keys only from the environment, never stored; never send a full key to the client; tests log in first (test/api.test.ts). `npm run account` creates or replaces the one account (no web sign-up).
- SOLID / clean architecture: one responsibility per module (`src/domain/services/`, `src/server/routes/`, `src/client/tabs/<screen>/`). Name injected repositories `...Repo` and service instances `...Service`. The domain imports only its own files. New dependencies go through a port and are wired in `build.ts`.
- Mac vs Cloudflare: one `Runtime` (`src/server/runtime.ts`) per entry point; never branch on the platform elsewhere. State shared between Worker copies (lockout, Meta pause, settings) lives in the database.
- Logging: use `c.log` / the `Log` port, never `console.*` in app code. Settings → Logs reads the `logs` table (7 days).
- Cloudflare free plan: 10 ms CPU and 50 outside requests per run. Keep one source per queue message; don't add work to the every-minute cron.
