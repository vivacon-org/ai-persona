# AI Persona architecture

The browser uses the standalone React client (`client/`) and Hono API (`server/`) locally (Node.js / Solare) and on Cloudflare Workers. Google Flow stays a manual step between prompt generation and media upload for now.

## Accounts and personas

Anyone can sign up (turn it off with `ALLOW_SIGNUP=false`). An account owns one or more **personas**. A persona is an isolated workspace: its own trends, ideas, media, posts, analytics, character, settings, logs and social accounts, invisible to every other persona.

- **Personas:** `personas.user_id` says whose a persona is. The session names the open one. Switching (`POST /api/personas/:id/open`) checks ownership and replaces the session with a new one, so no copy of the app can answer from a cached session of the previous persona. `users.persona_id` is the persona the next login opens. An account can have 10 (`MAX_PERSONAS`, our own number: every persona adds hourly background work). A user with several social accounts makes a persona for each; there is one account per network in a persona.
- **Never the wrong persona:** the page sends the persona it shows (`X-Persona`, `client/src/shared/api/open-persona.ts`). When another tab has opened a different one since, the server answers 409 `PERSONA_CHANGED` and the page asks which to go on with. The post button names the persona when there are several.
- **Deleting a persona:** `DELETE /api/personas/:id` removes the persona in one transaction (sessions and the next login move to the open persona), then `PersonaEraser` (`server/src/app/persona-eraser.ts`) empties every persona table and the persona's media folders. The id stays in `deleted_personas` for a day: the hourly housekeeping erases it again, for work that was still running or a file delete that failed. A new persona table goes in `PERSONA_TABLES` and a new media folder in `MEDIA_FOLDERS`; tests fail otherwise. The open persona and the owner persona cannot be deleted.
- **What personas of one account share:** the AI keys (key fields of plugins with category `ai`, `PersonaKeyDef.shared`): saving or removing one writes every persona's own encrypted copy in one transaction. AI limits are therefore counted over all of them (`CallLogRepoImpl`). A new persona starts with the open one's plugin switches, provider choices and app settings; later changes stay separate.
- **Isolation in the database:** every data table has `persona_id` leading its key, every repository is built for one persona (`new XRepoImpl(db, personaId)`) and every query filters on it. `server/test/unit/persona-sql.test.ts` fails on a query that touches a persona table without `persona_id`. The few platform queries that read all personas (cron, housekeeping, `cf:migrate`) are marked `/* all personas */`.
- **Isolation in media:** `PersonaMediaStore` maps another persona's keys to `<folder>/<persona id>/<rest>`; the owner keeps the old keys. Keys with `..`, `%`, backslashes or a persona-id-looking second segment are refused.
- **Per-persona container:** `app/platform.ts` holds what is shared (accounts, sessions, the persona list) and builds one `Container` per persona (`buildContainer(config, runtime, persona)`) from that persona's own decrypted keys. Containers are kept in memory and rebuilt when the persona's `keys_version` changes. Each process keeps the 32 used last (`MAX_CACHED_PERSONAS`). This is a memory bound, not a limit on customers: a persona that falls out is rebuilt from the database on its next request. The number is our own choice and can be raised.
- **Requests:** `app/app.ts` serves `/api/auth/*` and `/api/health`; every other `/api/*` and `/media/*` request needs a session cookie (`aip_session`, 30 days, only its SHA-256 is stored) and is handed to that persona's routes. `/pub/results/*` stays public so Meta can download media.
- **Auth:** PBKDF2 passwords peppered with `APP_SECRET`, optional two-factor login, growing locks after wrong passwords (see [SECURITY.md](SECURITY.md)); a password change or reset logs out every session of the user. Forgot password emails a one-time link valid for 30 minutes (Resend when `RESEND_API_KEY` is set, otherwise the link is written to the log).
- **API keys:** each account enters its own Meta, YouTube, Gemini and Cloudflare keys in Settings → Connections; the server never reads third-party keys from `.env` or Worker secrets. They are stored in `persona_keys`, encrypted with AES-256-GCM (key derived from `APP_SECRET`, bound to the persona and key name) and only the last 4 characters are ever shown. TikTok, YouTube and Meta are linked per persona with OAuth through the server's own TikTok app, Google OAuth client and Meta app (`/api/connections/{tiktok,youtube,meta}`); the grants are stored encrypted in the persona's settings, and a linked Meta Page's token and IDs are saved as the persona's Meta keys. A persona's own pasted YouTube credentials take precedence over a linked channel. The reference-image folder, the watermark tool (which uses the owner's own Gemini key) stay with the owner's first persona; the Workers AI binding works for all of the owner's personas.
- **Integrations are plugins:** every third-party service (Meta, YouTube, TikTok, Gemini, Cloudflare Workers AI) is a plugin in `server/src/plugins/<id>/`, listed in `plugins/registry.ts`. Its manifest names its credential fields (the allowed `persona_keys` names come from the manifests), its capabilities, and `create()` returns implementations of the core's ports. A plugin a persona turned off (`persona_integrations`) is built without keys or a linked account, so nothing uses it. The core never imports or names a plugin (`architecture.test.ts`). See [PLUGINS.md](PLUGINS.md).
- **Providers per part:** the core asks for a part of the app (text AI, image AI, trends, publishing, analytics, inbox), and `app/feature-providers.ts` finds the persona's provider(s) for it among the connected plugins, following the customer's choice (`persona_feature_providers`, Settings → Connections). With none connected, the part says which providers can be connected.
- **Webhooks:** `POST /api/webhooks/meta` has no session; Meta's signature is the proof. Events reach only the personas that linked the account with OAuth (`webhook_accounts`). See [PLUGINS.md](PLUGINS.md#webhooks).
- **Jobs:** the every-minute cron finds personas with due posts in one index-only query and queues `{personaId, publishId}`; the hourly cron queues one `{personaId, hourly}` message per persona (trend plan, insights, analytics, inbox, housekeeping). Locally, `node/local-job-schedule.ts` loops over the personas.

## Cloudflare deployment

```mermaid
flowchart LR
  Browser["Browser"]
  Flow["Google Flow"]
  Gemini["Gemini API"]
  Meta["Meta Graph API"]

  subgraph Cloudflare
    Assets["Workers Static Assets (client/dist)"]
    Worker["AI Persona Worker and Hono API"]
    D1["D1 (server/migrations)"]
    Media["KV by default, optional R2"]
    Gateway["Cloudflare AI Gateway"]
    WorkersAI["Workers AI (AI binding)"]
    Hourly["Hourly cron"]
    Minute["Every-minute cron"]
    Queue["ai-persona-fetch queue"]
    Consumer["Queue consumer (one job per invocation)"]
  end

  Browser --> Assets
  Browser --> Worker
  Worker -->|"Password reset email"| Resend["Resend (optional)"]
  Browser -. "Use prompt and upload result" .-> Flow
  Worker --> D1
  Worker --> Media
  Worker -->|"Generate persona images (FLUX.2)"| WorkersAI
  Worker -->|"Generate prompt and draft"| Gateway
  Gateway --> Gemini
  Worker -->|"Publish now or collect insights manually"| Meta
  Meta -->|"Download media via /pub/results/"| Worker
  Worker -->|"Refresh trends"| Queue
  Hourly -->|"Enqueue due sources and insight jobs"| Queue
  Hourly -->|"Housekeeping"| Worker
  Minute -->|"Enqueue scheduled publications"| Queue
  Queue --> Consumer
  Consumer -->|"Fetch feed pages, publish, or read insights"| Meta
  Consumer -->|"Write posts, trimmed snapshots, and job results"| D1
```

## Request flows

| Flow               | Where work happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generate a prompt  | `POST /api/candidates/:id/prompt` awaits the persona's text AI and returns the prompt and draft in the same response. The Cloudflare deployment routes Gemini requests through AI Gateway. For a Reel the AI gets the whole video with its sound: the server downloads it into memory (asking Meta for a fresh link when the old one expired), or the user adds the file (`POST /api/candidates/:id/reference-video`, kept in the temporary `frames/` folder until the prompt is written) or pastes the link of a public Reel (`videoUrl`). Only links a plugin can download are accepted, for now Instagram: another network needs only its own plugin with an `adapters.videoDownloader`. The popup of a trend post uses the same port to play a video that came with a cover only (`GET /api/trends/:id/video` finds the address, the browser plays it from Instagram, nothing is stored). When Meta shares no file, or for a pasted Reel link, the Meta plugin (`instagram-video-downloader.ts`, a `VideoDownloader`) reads the video from the public post page with plain `fetch`: no login, one page per prompt, 40 MB at most, never stored. Gemini cannot open Instagram links itself. A Reel over 10 seconds gives several `brief.parts`, saved in one prompt under `=== PART n OF m ===` lines that Studio splits; `textMode` chooses the on-screen text. The Gemini plugin uploads it to the Gemini Files API, straight to Google and not through AI Gateway, and deletes it after the answer. The script follows the reference's events, timing, cuts and speech; the persona replaces the person. With only a cover, the brief is marked `writtenFrom: "cover"` and Studio says it is a guess. |
| Define the persona | The Persona tab saves the profile and the short look (`settings`), a gallery of up to 24 images (`character_media`, images only, files under `persona/` in the media store) and style presets (`style_presets`, seeded with starters). Up to 4 pinned gallery images are the identity references.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Generate an image  | `POST /api/candidates/:id/generate-image` (Studio step 2) and `POST /api/persona/render` (Persona tab, free idea) both go through `CharacterRenderService`: pinned references + look + style preset + scene, one Workers AI call per request. It uses the persona's own `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (REST API); only the owner persona falls back to the Worker's `AI` binding. Studio saves the picture as a result to review; the Persona tab returns it without storing it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Refresh trends     | The API or hourly cron enqueues one message per source. A consumer fetches one Meta page, reads existing IDs in one query, and writes posts and trimmed snapshots in one D1 batch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Watermark removal  | Local Node.js / Solare only (`server/src/modules/watermark/`). Runs custom static scripts (FFmpeg/FFprobe) to clean generated images and videos before publishing. Hidden on Cloudflare (`CF_BUILD=1`). The list and every attempt with its log are in the database (`watermark_items`, `watermark_attempts`), the files in `web-data/watermark/`, so both survive a restart; History in the tab shows old attempts for a year.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Publish            | The API publishes a draft immediately. The every-minute cron queues due scheduled posts and the consumer publishes them. Both paths claim the post in D1 and save each platform result so retries skip completed platforms. Meta downloads finished media via `/pub/results/*` on both Cloudflare and Node.js.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Analytics          | Every connected network uses the same DB-backed feed and refresh routes. Details asks for daily activity (`?daily=1`), which networks that report it add (YouTube today). Daily reports use Pacific dates. Missing metrics are null. Stores hourly readings per post (`social_post_metrics`) and also displays Instagram publishing insights. Hourly housekeeping prunes `source = 'analytics'` readings older than 90 days.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Inbox              | Comments and mentions arrive by Meta webhook, and by an hourly sync (also Refresh in the tab) for Instagram, Facebook and YouTube. `InboxService` sorts them with word rules (no AI). A reply is drafted by the text AI on request and sent only when the user presses Send; the row is claimed first so it goes out once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Node.js / Solare deployment

- Local development and Solare Node 22 deployments run `server/src/node/node.ts`, serving the built `client/dist/` static assets, the Hono API, background jobs, and `/pub/results/*` (with HTTP `Range` support) for Meta auto-publishing.
- `npm run node:build` (`scripts/node-build.mjs`) produces the standalone `dist-node/` bundle with the Watermark tab enabled, for Solare or any Node.js VM.

## Publishing formats

| Format   | Instagram                                | Facebook Page                                  |
| -------- | ---------------------------------------- | ---------------------------------------------- |
| Photo    | One image                                | One image                                      |
| Reel     | One video                                | One hosted video uploaded through the Reel API |
| Story    | One image or video for eligible accounts | One image or video for eligible Pages          |
| Carousel | 2 to 10 images and videos                | 2 to 10 photos attached to a feed post         |

Old drafts infer the format from their media. Explicit Story selection is required. The current Flow upload limit is 25 MB per file. The feed-insights collector skips Stories.

## Standalone apps & Clean Architecture rules

`client/` and `server/` are **100% standalone** apps with separate `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, and `test/` folders (zero cross-imports between `client/` and `server/`). Enforced by `architecture.test.ts` in both apps:

- **Client (`client/src/`):** Feature-based React + Vite (`app/`, `features/{today,trends,persona,studio,publishing,analytics,settings,watermark}/`, `shared/`).
  - Each feature organizes code into subfolders (`api/`, `components/`, `styles/`, `types/`, `utils/`) with a barrel `index.ts`.
  - `shared/` never imports `features/` or `app/`.
  - `features/<name>/` never imports `app/` or another feature's internals (only `@/features/<other>` barrels).
  - `features/watermark/` is only loaded via `@watermark-tab` (`stub.tsx` when `CF_BUILD=1`).
- **Server (`server/src/`):**
  - `app/`: HTTP app (`app.ts`), platform and persona containers (`platform.ts`, `persona-config.ts`), DI composition root (`build.ts`), runtime contract (`runtime.ts`, `watermark-feature.ts`, `container.ts`)
  - `cli/`: admin & ops CLIs (`init-master-account.ts`, `fetch.ts`, `cf-migrate.ts`, `cf-secrets.ts`, `wrangler.ts`)
  - `node/` & `worker/`: local Node/Solare and Cloudflare Worker entrypoints
  - `modules/<name>/` (`accounts`, `trends`, `character`, `studio`, `publishing`, `inbox`, `settings`, `storage`, `shared`, `watermark`):
    - `domain/` has no I/O, no `node:*` imports, and never imports `infra/`, `routes.ts`, or outer `server/src/`.
    - Cross-module imports go only through `server/src/modules/<other>/index.ts`, with an acyclic dependency graph.
    - Pure infra DTOs/models live in `infra/**/model/` subfolders; one class/interface/enum per file across all of `server/src/`.
    - `modules/watermark/` is local-only and never imported by `worker/`, deployed modules, `shared/`, `app/build.ts`, or `app/app.ts`.
- **TypeScript strictness:** Both `client/` and `server/` enforce `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, and zero `any`. Each app's `scripts/lint.mjs` adds the house rules from `AGENTS.md`: inferred locals, explicit types on exported signatures and class fields, `unknown` only when narrowed, and no inline `import("...")` types.

## Manual DI Container (No DI Library)

The server uses plain TypeScript factory functions instead of a reflection-based DI library (such as InversifyJS or TSyringe):

- **Works with pure TypeScript interfaces:** Interfaces are erased at compile time; reflection DI cannot auto-wire them without string/symbol tokens or `abstract class`es. Manual wiring binds ports (`Database`, `MediaStore`, `TextAi`, `Publisher`, `*Repo`) directly with zero tokens.
- **Compile-time safety:** Missing or mismatched dependencies fail in `tsc --noEmit` rather than at runtime.
- **Pure `domain/` layer:** Domain services have zero framework/decorator imports (`@injectable`, `reflect-metadata`).
- **Cloudflare Workers performance:** Zero reflection/graph-resolution overhead on cold starts under the 10 ms free-plan CPU budget.
- **Modular & isolated:** Each feature module exposes a `module.ts` builder (`buildSharedModule`, `buildSettingsModule`, `buildTrendsModule`, `buildCharacterModule`, `buildStudioModule`, `buildPublishingModule`), `buildContainer` composes them, routes accept narrow `*RoutesDeps`, and each entrypoint (`node.ts`, `worker/index.ts`) caches one container instance while tests create isolated in-memory containers.

## Related docs

- [Cloudflare deployment](CLOUDFLARE.md)
- [Database ERD](ERD.md)
- [Integration plugins](PLUGINS.md)
