# AI Persona

Web app for an AI persona's Instagram: find trending posts, write Google Flow prompts, collect your Flow images, remove watermarks with Antigravity, post.

## Folders
- `web/`        the app (TypeScript: Hono server + React client). Code layers: `src/domain`, `src/infra`, `src/server`, `src/client`, `src/worker` (Cloudflare)
- `web-data/`   database (`app.sqlite`) and your Flow images (`media/results`). Instagram images are never stored, only links
- `flow-results/` images you downloaded from Flow by hand
- `web/docs/` ARCHITECTURE.md (how it works, diagrams, how to maintain), CLOUDFLARE.md (deploy), architecture.html (the same, diagrams drawn)
- `web/AGENTS.md` rules for coding agents
- `.env`        secrets only (private, never share). `.env.example` lists the names

## Set up on a new machine
1. Install **Node.js 24+** (`node -v`).
2. Copy or clone this folder. Secrets, the database and reference photos are not included (`.gitignore` keeps them out).
3. Copy `.env.example` to `.env` in this folder and fill in the values:
   - `APP_SECRET`: generate a random secret (macOS/Linux: `openssl rand -base64 32`; PowerShell: `[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Max 256 }))`).
   - `META_ACCESS_TOKEN`, `META_IG_USER_ID`, `META_PAGE_ID`, `GEMINI_API_KEY` (and optional `ANTIGRAVITY_API_KEY`).
4. Install Node dependencies and build the client:
   ```sh
   cd web
   npm install
   npm run build
   ```
5. *(Optional — for the **Watermark** tab)* Install the local watermark tools (see **Watermark removal setup** below):
   - Windows (PowerShell in `web/`): `.\scripts\setup-watermark.ps1`
   - macOS / Linux (or if Python & FFmpeg are already installed): `npm run watermark:setup`
   - Verify anytime with `npm run watermark:check`.
6. Create the one login account and start the server:
   - **macOS / Linux** (when located at `~/ai-persona`):
     ```sh
     npm run account
     npm start
     ```
   - **Windows** (or any custom folder — point `AI_PERSONA_ROOT` to the parent folder containing `.env` and `web-data/`):
     ```powershell
     $env:AI_PERSONA_ROOT = "H:\Projects\ai-persona"
     npm run account
     npm start
     ```
   Open `http://localhost:8787` and log in.
7. Settings → Persona: paste her profile (Download `.md` on the old machine gives it). Or copy `web-data/` to keep all old data, persona included (use the same `APP_SECRET`, or run `npm run account` again).

## Watermark removal setup (local server only)
The **Watermark** tab runs locally via the Node server (`npm start`; unavailable on Cloudflare Workers) and supports both local drag-and-drop uploads (video & image) and internet URLs (YouTube, Facebook, Instagram, TikTok, direct links).

External tools required on the host machine:
- **Antigravity CLI (`agy`)** — on `PATH` (or set `ANTIGRAVITY_CLI`).
- **FFmpeg & FFprobe** — on `PATH` (Windows: `winget install --id Gyan.FFmpeg -e`; macOS: `brew install ffmpeg`).
- **Python 3.12+** — on `PATH` (or set `WATERMARK_PYTHON`).
- **Python packages** listed in `web/requirements-watermark.txt`:
  - Required: `yt-dlp` (URL downloads), `numpy` (pixel/frame repair math).
  - Recommended: `pillow`, `opencv-python-headless` (higher-quality image/video inpainting).

Install & verify:
```sh
cd web
npm run watermark:setup   # installs requirements-watermark.txt via pip and checks all tools
npm run watermark:check   # read-only check of agy, ffmpeg, ffprobe, python, and Python packages
```

Authentication in the **Watermark** tab:
- **OAuth (default):** click **Sign in with Google** inside the **Watermark** tab (uses `agy login --no-browser` so any member can sign in from their own browser and paste the callback code).
- **API key (optional):** flip the **OAuth / API key** switch in the **Watermark** tab and set `ANTIGRAVITY_API_KEY` in `.env` (restart the server after editing `.env`).

## Commands (in `web/`)
    npm start                      # server + app on http://localhost:8787 (run "npm run build" first after code changes)
    npm run build                  # build React client into dist/
    npm run dev                    # live-reload mode while editing (http://localhost:5173)
    npm test                       # unit tests (never call Meta or Gemini)
    npm run test:worker            # the Cloudflare Worker in its real runtime, locally (D1, R2, queue, crons)
    npm run typecheck              # TypeScript check
    npm run account                # create or replace the one login account
    npm run watermark:setup        # install Python watermark dependencies (requirements-watermark.txt) and check host tools
    npm run watermark:check        # check agy, ffmpeg, ffprobe, python, and Python packages
    ./scripts/install-server.sh    # keep the server running on this Mac (--remove to undo)

## Secrets and settings
- `.env` holds secrets only: `GEMINI_API_KEY`, `META_ACCESS_TOKEN`, `META_IG_USER_ID`, `META_PAGE_ID`, `APP_SECRET`, and optional `ANTIGRAVITY_API_KEY`.
- Everything else (Gemini models and limits, fetch timing, posts per check) is in the app: Settings → App settings.
- `npm run account` creates or replaces the one login account.

## Rules
- Prompts never describe the face or identity of the person in the reference post.
- Label posts as AI on Instagram/Facebook. Keep the persona clearly adult.
