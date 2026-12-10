# AI Persona: architecture, roadmap, how to run

Web app that runs the Instagram account of **Celine Melita**, a fictional, adult, AI-made influencer.
One person uses it. It finds posts that are taking off, turns a chosen post into a prompt for Google Flow,
collects the images made in Flow, and posts them to Instagram and Facebook.

Read this first, then `AGENTS.md` (rules), then `docs/CLOUDFLARE.md` (deploy).

---

## 1. The workflow (what the user does)

| Tab | What happens | Who does the work |
|---|---|---|
| **Today** | Home: next steps with counts, hot trends (5x usual or more), limits (hashtags, Gemini, Meta), reach of her last posts | - |
| **Trends** | Posts from watched accounts and hashtags, ranked by how fast they grow compared with their source's usual. Accounts rank 2x higher. Small pages (accounts 12, hashtags 8 posts); infinite scroll loads more. Keys: J/K, ←/→, P pick, S skip (with Undo), O open | Meta API only, no AI |
| **Studio** | A grid of post ideas (picked posts) with filters; a click opens a large window (`#candidates/<id>`, J/K next/previous, keys 1-3 for steps) with the reference on the left and one step on the right. Three steps, filters (Needs prompt · Waiting for Flow images · To review · Ready to post). ① one Flow prompt per image of the post plus a post draft from the same AI call (the call lists outfits/settings of the last 14 days so posts don't look alike). ② the user makes images in Google Flow, drops them on the card (converted to JPEG in the browser), compares each with the reference (keys G / D / U), marks Good enough or Discard. ③ "New post" opens the post editor with the good images and the AI draft | Gemini, 1 call per image the user asks for; Flow by hand |
| **Posts** | Every post in one list with filters Drafts · Scheduled · Failed · Published (opens on what needs you, failed first). Post editor: images (1 or a carousel of up to 10), caption, hashtags, alt text, collaborators, location, Instagram / Facebook, now / schedule / manual; checks before posting (JPEG, 4:5 to 1.91:1, 8 MB, reused image, caption length, AI label), phone preview, best hours by reach; closing saves. "+ New post" builds a carousel from good images of several post ideas. Published: links and insights (reach, likes, comments, saves, shares, views) read 1 h, 1 day, 3 days and 7 days after posting; best posts | Meta API (auto, insights) or the user (manual) |
| **Setup** | Watched accounts and hashtags (add, pause, remove), follower growth of watched accounts, hashtag budget (which hashtag holds a slot, when it frees up), API usage | - |

Google Flow has no API. It stays a manual step on purpose.

---

## 2. System diagram: core parts and third parties

```mermaid
flowchart TB
  user([User in a browser])

  subgraph app["AI Persona (same code on Mac and Cloudflare)"]
    client["Web client<br/>React (src/client)"]
    api["HTTP API<br/>Hono (src/server/app.ts)"]
    subgraph domain["Domain (src/domain): pure TypeScript, no I/O"]
      uc["Use cases<br/>Sources, Trends, Candidates, Publish"]
      score["Scoring<br/>growth per hour vs source's usual"]
      prompt["Flow prompt builder"]
    end
    subgraph infra["Adapters (src/infra)"]
      metaA["Meta adapter<br/>feed + publishers"]
      gemA["Gemini adapter<br/>+ rate limiter"]
      db["SQL repos<br/>(Sql interface)"]
      files["Media store"]
    end
    jobs["Timers<br/>fetch due sources, publish scheduled"]
  end

  meta[("Meta Graph API<br/>Instagram + Facebook")]
  igcdn[("Instagram CDN<br/>image links")]
  gemini[("Google Gemini API")]
  flow[("Google Flow<br/>manual, no API")]
  store[("SQLite file / Cloudflare D1")]
  blob[("Folder on Mac / Cloudflare R2")]

  user --> client --> api --> uc
  uc --> score & prompt
  uc --> metaA & gemA & db & files
  jobs --> uc
  metaA -- "business_discovery, hashtag top_media,<br/>media + media_publish, Page photos" --> meta
  client -- "shows images by link<br/>(nothing stored)" --> igcdn
  uc -- "reads 1 image into memory<br/>for the prompt" --> igcdn
  gemA -- "image + persona -> brief + caption (JSON)" --> gemini
  user -. "copies prompt, makes images,<br/>uploads them" .-> flow
  db --> store
  files --> blob
  meta -- "downloads images to post<br/>from /pub/results/*" --> blob
```

### Main flow, step by step

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant A as App
  participant M as Meta API
  participant C as Instagram CDN
  participant G as Gemini
  participant F as Google Flow

  Note over A,M: Timer: accounts every 1 h, hashtags every 3 h (4 sources in parallel)
  A->>M: business_discovery / hashtag top_media (page of 25 / 10)
  M-->>A: posts + like/comment counts + image links + next-page cursor
  A->>A: save post + count snapshot, rank by growth/h vs usual
  U->>A: Trends: Pick a post
  A->>A: Candidate with the image LINKS only
  U->>A: Write prompt for image N
  A->>C: download image N into memory (refresh link via Meta if expired)
  A->>G: image + persona profile (1 call)
  G-->>A: brief (shot, moment, pose, outfit, setting, light, framing, mood) + caption, hashtags, alt text
  A-->>U: Flow prompt (real phone-photo style) + post draft
  U->>F: paste prompt, generate with the saved character
  U->>A: upload Flow images, mark Good enough
  U->>A: Publish: editor prefilled from the draft (no extra AI call)
  alt auto (needs public image URLs = Cloudflare)
    A->>M: create media (+ carousel), wait FINISHED, media_publish, Page photos for Facebook
    M->>A: GET /pub/results/<file> (downloads the image)
  else manual
    U->>U: copy caption, download images, post by hand, then Mark as posted
  end
```

---

## 3. Code layout (clean architecture)

```
src/
  domain/      pure logic, no I/O, no Node or Cloudflare imports
    model.ts      entities: Source, Post, Snapshot, Candidate (media links + one Idea per image), FlowResult, Publication
    ports.ts      interfaces the domain needs: repos, TrendFeed, MediaStore, AiWriter, Publisher, Clock
    services/     one file per service (one reason to change each); index.ts exports them all
      sources.ts        SourcesService: watched accounts and hashtags
      trend-fetcher.ts  TrendFetcher: due plan, Meta paging, saving posts and counts
      trends.ts         TrendsService: ranking, filters, pick / skip
      candidates.ts     CandidatesService: post ideas, prompts, Flow images (needs only a PostRefresher)
      post-rules.ts     pure Instagram rules: LIMITS, checkPost, cleanDraft, fullCaptionOf
      post-lookup.ts    PostLookup: find a post, editable check, run the rules
      posts.ts          PostsService: drafts (create, edit, fill caption, delete)
      publishing.ts     PublishingService: now / schedule / manual, publishDue, no double posts
      insights.ts       InsightsService: reach and likes at 1 h, 1 day, 3 days, 7 days
      cleanup.ts        CleanupService: deletes discarded Flow images after 7 days (unless a post uses them)
      shared.ts         ids and time constants
    scoring.ts    perHour, median, rank
    prompt.ts     flowPrompt(brief) and hashtagsIn(text)
  infra/       adapters (implement ports)
    meta.ts       MetaGraph client, MetaTrendFeed (paging), InstagramPublisher, FacebookPublisher
    gemini.ts     GeminiClient (model fallback, 429 handling), RateLimiter, GeminiWriter
    sqlite.ts     Sql interface, migrate (Mac), repos (same SQL for SQLite and D1), NodeSql
    cloudflare.ts D1Sql, R2MediaStore
    files.ts      LocalMediaStore (Mac)
    log.ts        AppLogger + sinks: ConsoleSink (text on the Mac, JSON on Cloudflare), DbSink (Settings → Logs)
    log-node.ts   FileSink (Mac): ~/ai-persona/logs/app-<day>.log, kept 14 days
    persona.ts    StoredPersona: her profile in the database (Settings → Persona)
    secrets.ts    password hash (PBKDF2 + APP_SECRET pepper), cookie signer (WebCrypto: Node and Workers)
    config.ts     configFrom(values): secrets + deploy values only; config-node.ts reads ~/ai-persona/.env
  server/
    runtime.ts    the Runtime interface: what differs between Mac and Cloudflare (database, files, log sinks, password rounds)
    build.ts      buildContainer(config, runtime): the only place that knows concrete classes (no Node imports)
    app.ts        error mapping (DomainError -> 4xx/503, quota -> 429, Meta -> 502) + mounts routes/
    routes/       one file per screen: auth.ts (login + guard), settings.ts, trends.ts, studio.ts, posts.ts; http.ts helpers
    auth.ts       the one login account and signed cookies
    keys.ts       read-only API key hints and the Test calls
    tuning.ts     app settings (models, limits, fetch timing): validated, saved in the database, applied live
    node.ts       Mac entry: API + static client + timers; container.ts makes the Mac runtime and container
    account.ts    npm run account [-- --remote]: create or replace the login account (no web sign-up)
    wrangler.ts   Mac-side helpers that talk to Cloudflare through wrangler (D1 queries, WranglerSettings)
    cf-secrets.ts npm run cf:secrets: .env secrets → wrangler secret put (through a pipe, never shown)
    cf-migrate.ts npm run cf:migrate -- --remote: Mac database rows → D1, Flow images → R2, then counts checked
    cli.ts        one-off fetch (npm run fetch)
  worker/
    index.ts      Cloudflare entry: fetch (API, /pub, assets), scheduled (cron), queue (one source per message)
    runtime.ts    the Cloudflare runtime: D1, R2, JSON console logs, light password rounds
  client/       React app, no server code
    main.tsx, App.tsx   entry; App = login gate + menu + tabs (hash routing: #today, #trends, #candidates/<id>, …)
    Login.tsx           login page
    api.ts              fetch wrapper + shared types; a 401 sends the user back to the login page
    tabs/               one file per screen: Today, Trends, Candidates (Studio), Publish (Posts), Setup (Settings)
      studio/             StudioWindow (the 3-step window), StudioTile, Steps
      posts/              PostModal (editor), NewPostPicker, Published (with insights)
      settings/           PersonaPanel, TuningPanel, KeysPanel, LogsPanel, AccountPanel, GrowthCell
    limits.tsx          Meter and the connections/limits list (Today and Settings)
    insights.ts         bestHoursOf (Posts and Studio)
    components.tsx, flow.tsx, stage.ts, icons.tsx   shared widgets, Flow upload/compare, workflow stage rule, menu icons
    styles.css          the whole design system (CSS variables, dark + light)
test/           vitest; test/no-network.ts blocks every real network call
```

Rules: the domain only talks to ports (it imports nothing from infra, server, Node or Hono). Each service file has one job.
Services get their dependencies in the constructor, as interfaces; `build.ts` is the only place that picks the concrete classes.
Small interfaces where a service needs only one method (CandidatesService gets a `PostRefresher`, not the whole fetcher). Adding Claude as a writer = a new `AiWriter` class in `infra/` + one line in `build.ts`.

### Data (tables in `migrations/*.sql`; add a new file, never edit an applied one)

| Table | Holds |
|---|---|
| sources | watched accounts / hashtags, active flag, last fetch, last error, next-page cursor |
| posts | trending posts (links only, never image files), status new / picked / skipped |
| snapshots | like + comment counts over time (for growth per hour) |
| candidates | picked posts as JSON: media links, one Idea (brief, prompt, draft) per image |
| results | Flow images the user uploaded (file key, status, which image it was made from, width, height, bytes) |
| publications | posts to publish: images, caption, hashtags, platforms, mode, schedule, results |
| hashtags | Instagram hashtag ids and last use (max 30 different per 7 days; a search or a top_media read both count as use) |
| post_metrics | insights readings of her posts (one row per reading) |
| source_stats | followers of watched accounts at each fetch (growth) |
| api_calls | Gemini calls, for the per-minute and per-day limits |
| settings | login email + password hash (`auth.*`), app settings (`tune.*`), her profile (`persona.text`). Never API keys |

### API (all under `/api`, JSON)

`status` · `sources` (GET, POST, PATCH/:id, DELETE/:id) · `trends` (GET; POST fetch, more, clear; GET progress; POST :id/pick, skip, unskip) ·
`candidates` (GET; POST :id/prompt, :id/discard, :id/results [multipart "files" + "sizes" WxH]; PATCH :id) · `results` (GET; POST :id/good|discarded|pending) ·
`publications` (GET, POST, PATCH/:id, DELETE/:id; POST :id/fill/draft|original, :id/caption, :id/submit, :id/posted, :id/unschedule; GET :id/check) ·
`insights` (GET; POST collect) · `hashtags` (GET: slots in the 7-day window) · `sources/growth` (GET) ·
`persona` (GET, PUT) · `auth` (GET status; POST login, logout; open without login) · `keys` (GET hints; POST test/meta|gemini) · `settings` (GET; PUT :key) ·
`logs` (GET: last 7 days, problems only; `?level=all` for everything) · `health` (GET, open without login: `{ok, runtime}`).
Everything except `/api/auth/*` and `/api/health` needs the login cookie.
`/media/*` serves stored files to the client. On Cloudflare `/pub/results/*` is public so Meta can download images.

---

## 4. Third parties and their limits

| Service | Used for | Limits and gotchas |
|---|---|---|
| **Meta Graph API** v21.0 | read accounts (business_discovery), hashtags (ig_hashtag_search, top_media), publish (Instagram content publishing, Facebook Page photos) | token in a Bearer header only; pause for 1 hour at 90% of `x-app-usage`; insights need `instagram_manage_insights`; only **JPEG** images 4:5 to 1.91:1, max 8 MB can be auto-published; **30 different hashtags per 7 days**; only business/creator accounts can be read; hashtag top_media takes 4-12 s (server time at Meta); pages are small (accounts 12, hashtags 8; more load on scroll); Refresh skips sources read in the last 15 min; at 75% usage the app reads accounts only; reels of other accounts often have no media_url; ~100 published posts per 24 h; images must be at a **public URL** |
| **Instagram CDN** | images of trending posts | links expire after some days; the app asks Meta again for a fresh link; nothing is stored |
| **Google Gemini** | 1 call per prompt: brief + post draft (JSON schema); optional new caption | free tier; flash-lite first (~2 s), flash as backup (11-20 s); app limits: lite 10/min 500/day, flash 5/min 100/day; day resets midnight Pacific |
| **Google Flow** | making the images of the persona from the prompt | no API: manual. Results look real only if the saved character is built from real-looking reference photos (kept outside this project; the app does not use them) |
| **Cloudflare** (planned) | Workers, D1, R2, Queues, Cron, Workers Logs | free plan: 100k requests/day, 10 ms CPU per call (cron and queue too), 50 outside requests per call (carousel readiness is checked with one `?ids=` call per round to stay under it), 5 cron triggers, Queues 10k ops/day. Our use per day: `docs/CLOUDFLARE.md` |

---

## 5. How it runs locally (Mac, today)

```mermaid
flowchart LR
  l_b([Browser http://localhost:8787]) --> l_n["Node 26 process<br/>tsx src/server/node.ts"]
  l_n --> l_s[("~/ai-persona/web-data/app.sqlite<br/>node:sqlite")]
  l_n --> l_m[("~/ai-persona/web-data/media/results")]
  l_n --> l_e[["~/ai-persona/.env<br/>secrets only"]]
  l_n -- "every 10 min: due sources" --> l_meta[(Meta)]
  l_n -- "every 1 min: scheduled posts" --> l_meta
```

- Folders: code in `~/ai-persona/web`; data outside the code in `~/ai-persona/web-data` (database incl. persona, Flow images) and `.env` (secrets).
- Run: `npx vite build && npm start` (or `npm run dev` for live reload on :5173). Keep it running: `./scripts/install-server.sh` (launchd).
- Bound to 127.0.0.1 only, and every page needs the login.
- **Auto-publish is off locally**: Meta must download images from a public URL, and the Mac has none. Use **Manual** mode.
- Logs: the terminal, `~/ai-persona/logs/app-<day>.log` (14 days), and Settings → Logs (7 days, from the database).

## 6. How it runs on Cloudflare (code ready, not deployed)

```mermaid
flowchart LR
  c_b([Browser]) --> c_acc{"Cloudflare Access<br/>login (owner only)"}
  c_acc --> c_w["Worker ai-persona<br/>src/worker/index.ts"]
  c_w -- "static files" --> c_as[("Assets: dist/")]
  c_w --> c_d1[("D1 ai-persona")]
  c_w --> c_r2[("R2 ai-persona-media<br/>Flow images")]
  c_cron1(["Cron 0 * * * *"]) --> c_w
  c_cron2(["Cron * * * * *"]) --> c_w
  c_w -- "one message per due source" --> c_q[["Queue ai-persona-fetch"]] --> c_w
  c_w --> c_meta[(Meta API)]
  c_w --> c_gem[(Gemini)]
  c_meta -- "GET /pub/results/* (Access bypass)" --> c_w
```

- Same domain and API code. What differs is one `Runtime` object (section 6a); nothing else asks where it runs.
- Hourly cron: puts each **due** source on the queue (one source per Worker run keeps CPU and outside requests inside free limits), reads post insights, then housekeeping. The every-minute cron publishes scheduled posts.
- `/pub/results/*` is public so Meta can fetch images: **auto-publish works here**.
- Secrets: `npm run cf:secrets` gives APP_SECRET, META_ACCESS_TOKEN and GEMINI_API_KEY from `.env` to the Worker. IDs are plain vars in `wrangler.jsonc`.
- The login is made from the Mac: `npm run account -- --remote` (hashed with Cloudflare's rounds and the same APP_SECRET).
- Data: `npm run cf:migrate -- --remote` copies the Mac database to D1 and the Flow images to R2, then compares the row counts.
- Set `PUBLIC_BASE_URL` in `wrangler.jsonc`: a cron can start the Worker before any request, and without it scheduled posts cannot get public image links.
- Tested on this Mac with `wrangler dev` (2026-12-10): data and image copy, login and lockout, media and /pub with cache headers, hourly cron, queue fetch, logs in D1 and as JSON in the console. Deploy steps: `docs/CLOUDFLARE.md`.

### 6a. Mac vs Cloudflare: one interface, two runtimes

`src/server/runtime.ts` defines `Runtime`. Each entry point makes one and gives it to `buildContainer(config, runtime)`:

| | Mac (`container.ts` → `macRuntime`) | Cloudflare (`worker/runtime.ts` → `cloudflareRuntime`) |
|---|---|---|
| Database (`sql`) | node:sqlite file `web-data/app.sqlite` | D1 `ai-persona` (same SQL, same migrations) |
| Files (`media`) | folder `web-data/media` (LocalMediaStore) | R2 bucket `ai-persona-media` (R2MediaStore) |
| Logs (`logSinks`) | console text + daily file in `~/ai-persona/logs` | console JSON → Workers Logs (dashboard, `npm run cf:logs`) |
| Password rounds | 100,000 | 20,000 (free plan: 10 ms CPU per request) |
| Both | the database log (Settings → Logs, 7 days), housekeeping every hour | |

Things one copy of the app must share with the others (Cloudflare runs several at once) live in the database, not in memory:
login lockout (`state.loginLock`), the Meta 90% pause (`state.metaUsage`), and app settings (reloaded every 30 s).
A password hash made with other rounds is replaced at the next good login, so moving between runtimes needs no manual step.

---

## 7. Roadmap

### Done
- Trends from Meta only: ranking by growth per hour, accounts first and fetched more often, hashtags paged (infinite scroll), refresh / start fresh, pause / remove sources.
- Candidates: one prompt per image, prompt + post draft in one Gemini call, real-phone-photo prompt style, links only (no Instagram files stored).
- Flow results upload (JPEG conversion), side-by-side review; Publish editor with every option; manual posting; scheduler.
- Same code ready for Cloudflare (Worker, D1, R2, Queue, crons).
- 2026-12-10, from two code and UX reviews:
  - Safety: Meta pause ends after 1 hour; a retry only posts to platforms that failed (no double post); posts stuck in "publishing" for 15 min become failed; impossible scheduled posts become failed; checks block auto-posting of non-JPEG or wrong-shape images.
  - Features: Today screen, post insights, best hours, hashtag budget, follower growth, variety guard, hot-trend badge.
  - UX: menu badges, Back button, tabs keep their state, Undo for Skip and Discard, save on close, keyboard keys, phone layout, dark-mode contrast, accessible buttons.
- Modern UI, one login account, secrets only from the environment, app settings in the database.
- Unit tests (`npm test`), no network. Worker tests (`npm run test:worker`): the built Worker in workerd with local D1, R2 and queue; outside requests answered by the test.

### Next
1. **Cloudflare deploy**: the owner creates the free account and a token (`docs/CLOUDFLARE.md`); then create D1 / R2 / queue, secrets, deploy, copy data from the Mac, set up Access with the `/pub/*` bypass.
2. **First real auto-publish** to Instagram and Facebook: only with the owner's explicit OK.
3. **Image realism**: rebuild the Flow character from real-looking refs; tune the prompt from feedback.

### Later (ideas)
- "What worked" by brief fields (outfit, setting, mood) once there are 10+ measured posts.
- Posting queue with a daily rhythm; read `content_publishing_limit` before publishing.
- Comment inbox with reply drafts the owner approves (needs `instagram_manage_comments`).
- Stories and Reels from Flow results.
- Claude as another `AiWriter`.

### Open points for the owner
- Outfits may be sexy and body-confident (owner's choice, 2026-12-10), always within Instagram's rules: no nudity.
- An account can only be watched if it is a business or creator account.


## 8. How to maintain (common changes)

| I want to… | Change |
|---|---|
| add a screen | a file in `src/client/tabs/` (its parts in a sub-folder), one line in `TABS` in `App.tsx`, an icon in `icons.tsx` |
| add an API endpoint | a route in the matching `src/server/routes/*.ts` that calls a service method; logic goes in `src/domain/services/` |
| add a table or column | a new file `migrations/000N_name.sql` (`npx wrangler d1 migrations create ai-persona name`; never edit applied ones) + repo methods in `src/infra/sqlite.ts` |
| change her profile (style, voice, rules) | no code: Settings → Persona |
| add a service | a new file in `src/domain/services/`, export it in `index.ts`, wire it in `build.ts` |
| change Instagram's rules | `src/domain/services/post-rules.ts` (pure functions, easy to test) |
| change the Flow prompt | `src/domain/prompt.ts` (fixed text) and the Gemini rules in `src/infra/gemini.ts` (`brief()`) |
| add an app setting | one entry in `TUNING` and the mapping in `fromConfig`/`write` in `src/server/tuning.ts` |
| add a secret | read it in `configFrom` (`src/infra/config.ts`), add it to `.env.example` and to `NAMES` in `cf-secrets.ts`, show a hint in `keyList` (`keys.ts`) |
| make something work differently on Mac and Cloudflare | a field in `Runtime` (`src/server/runtime.ts`), set in `macRuntime` and `cloudflareRuntime`; never an `if (cloudflare)` in the code |
| log something | `c.log.info / warn / error(text, data)`; services get a `Log` (`ports.ts`). It reaches every sink of the runtime and Settings → Logs |
| change the look | `src/client/styles.css` (colors and sizes are CSS variables at the top) |
| use another AI | a new class implementing `AiWriter` (`src/domain/ports.ts`) in `src/infra/`, wired in `src/server/build.ts` |

After a change: `npm run typecheck && npm test && npm run test:worker`, then restart the server.

## Login and API keys (added 2026-12-10)

- One owner account (email + password), and only one. There is no sign-up page or route: `npm run account` on the server creates it or replaces it. The password hash is PBKDF2 of HMAC(APP_SECRET, password): 100,000 rounds on the Mac, 20,000 on Cloudflare (section 6a), so the database alone is not enough to guess it.
- The login cookie `aip_session` is HttpOnly and SameSite=Lax, and lasts 30 days. It is signed with HMAC and also carries a fingerprint of the password hash, so changing the password (`npm run account`) logs out every browser. There is no change-password form in the app.
- `/api/*` and `/media/*` need the login, except `/api/auth/*`. On Cloudflare, `/pub/results/*` stays public so Meta can download images.
- After 5 wrong passwords, login is locked for 60 s (counted in the database, so all Cloudflare copies agree).
- Forgot the password: run `npm run account` again.
- API keys (Meta token, IG user id, FB page id, Gemini key) and APP_SECRET are injected at runtime: `~/ai-persona/.env` on the Mac (restart after a change), `npm run cf:secrets` on Cloudflare. They are never stored in the database. Settings shows them read-only (set / not set, last 4 characters) with a Test button.
- APP_SECRET also signs login cookies. Changing it logs everyone out and the password no longer matches: run `npm run account` again.

## App settings vs secrets (added 2026-12-10)

- `.env` (Mac) and Worker secrets hold only secrets and deploy values: GEMINI_API_KEY, META_ACCESS_TOKEN, META_IG_USER_ID, META_PAGE_ID, APP_SECRET, and optional WEB_PORT, META_GRAPH_VERSION, PUBLIC_MEDIA_BASE_URL.
- Everything else is in Settings → App settings, saved in the `settings` table (`tune.*` keys): the two Gemini models with their per-minute and per-day limits, how often accounts and hashtags are checked (or Off), posts per check, and the account priority.
- Only valid values can be saved: fixed choices, whole numbers inside a range, and model names from Gemini's live model list (cached 1 h). Changes apply at once (`src/server/tuning.ts`), with no restart.
- The old `.env` was backed up to `.env.bak-2026-12-10`. Its tuning values were copied into the database; old pipeline names (TREND_FILTER, FILTER_MAX_PER_RUN, …) were dropped because nothing read them.
