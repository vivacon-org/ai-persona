# AI Persona

Web app for an AI persona's Instagram: find trending posts, write Google Flow prompts, collect your Flow images, post.

## Folders
- `web/`        the app (TypeScript: Hono server + React client). Code layers: `src/domain`, `src/infra`, `src/server`, `src/client`, `src/worker` (Cloudflare)
- `web-data/`   database (`app.sqlite`) and your Flow images (`media/results`). Instagram images are never stored, only links
- `flow-results/` images you downloaded from Flow by hand
- `web/docs/` ARCHITECTURE.md (how it works, diagrams, how to maintain), CLOUDFLARE.md (deploy), architecture.html (the same, diagrams drawn)
- `web/AGENTS.md` rules for coding agents
- `.env`        secrets only (private, never share). `.env.example` lists the names

## Set up on a new machine
1. Install Node 24 or newer.
2. Copy this folder (or clone it). Secrets, the database and the reference photos are not included: `.gitignore` keeps them out.
3. `cp .env.example .env`, then fill in the values (APP_SECRET: `openssl rand -base64 32`).
4. `cd web && npm install && npx vite build`
5. `npm run account` to create the login account, then `npm start` and open http://localhost:8787.
6. Settings → Persona: paste her profile (Download .md on the old machine gives it). Or copy `web-data/` to keep all old data, persona included (use the same APP_SECRET, or run `npm run account` again).

## Commands (in `web/`)
    npm start                      # server + app on http://localhost:8787 (run "npx vite build" first after code changes)
    npm run dev                    # live-reload mode while editing (http://localhost:5173)
    npm test                       # unit tests (never call Meta or Gemini)
    npm run test:worker            # the Cloudflare Worker in its real runtime, locally (D1, R2, queue, crons)
    npm run typecheck              # TypeScript check
    npm run account                # create or replace the one login account
    ./scripts/install-server.sh    # keep the server running on this Mac (--remove to undo)

## Secrets and settings
- `.env` holds secrets only: GEMINI_API_KEY, META_ACCESS_TOKEN, META_IG_USER_ID, META_PAGE_ID, APP_SECRET.
- Everything else (Gemini models and limits, fetch timing, posts per check) is in the app: Settings → App settings.
- `npm run account` creates or replaces the one login account.

## Rules
- Prompts never describe the face or identity of the person in the reference post.
- Label posts as AI on Instagram/Facebook. Keep the persona clearly adult.
