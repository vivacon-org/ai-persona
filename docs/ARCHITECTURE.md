# AI Persona architecture

The browser uses the standalone React client (`client/`) and Hono API (`server/`) locally (Node.js / Solare) and on Cloudflare Workers. Google Flow stays a manual step between prompt generation and media upload for now.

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

| Flow | Where work happens |
| --- | --- |
| Generate a prompt | `POST /api/candidates/:id/prompt` awaits Gemini and returns the prompt and draft in the same response. The Cloudflare deployment routes Gemini requests through AI Gateway. |
| Define the persona | The Persona tab saves the profile and the short look (`settings`), a gallery of up to 24 images (`persona_media`, images only, files under `persona/` in the media store) and style presets (`style_presets`, seeded with starters). Up to 4 pinned gallery images are the identity references. |
| Generate an image | `POST /api/candidates/:id/generate-image` (Studio step 2) and `POST /api/persona/render` (Persona tab, free idea) both go through `PersonaRenderService`: pinned references + look + style preset + scene, one Workers AI call per request. On Cloudflare it uses the `AI` binding; locally the REST API with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Studio saves the picture as a result to review; the Persona tab returns it without storing it. |
| Refresh trends | The API or hourly cron enqueues one message per source. A consumer fetches one Meta page, reads existing IDs in one query, and writes posts and trimmed snapshots in one D1 batch. |
| Watermark removal | Local Node.js / Solare only (`server/src/modules/watermark/`). Runs custom static scripts (FFmpeg/FFprobe) to clean generated images and videos before publishing. Hidden on Cloudflare (`CF_BUILD=1`). |
| Publish | The API publishes a draft immediately. The every-minute cron queues due scheduled posts and the consumer publishes them. Both paths claim the post in D1 and save each platform result so retries skip completed platforms. Meta downloads finished media via `/pub/results/*` on both Cloudflare and Node.js. |
| Analytics | Instagram, Facebook, YouTube and TikTok use the same DB-backed feed and refresh routes. YouTube Details requests daily activity for the visible videos via `GET /api/analytics/youtube?daily=1`. Daily reports use Pacific dates. Missing metrics are null. Stores hourly readings per post (`social_post_metrics`) and also displays Instagram publishing insights. Hourly housekeeping prunes `source = 'analytics'` readings older than 90 days. |

## Node.js / Solare deployment

- Local development and Solare Node 22 deployments run `server/src/node/node.ts`, serving the built `client/dist/` static assets, the Hono API, background jobs, and `/pub/results/*` (with HTTP `Range` support) for Meta auto-publishing.
- `scripts/solare-build.mjs` produces the standalone `dist-solare/` bundle with the Watermark tab enabled.

## Publishing formats

| Format | Instagram | Facebook Page |
| --- | --- | --- |
| Photo | One image | One image |
| Reel | One video | One hosted video uploaded through the Reel API |
| Story | One image or video for eligible accounts | One image or video for eligible Pages |
| Carousel | 2 to 10 images and videos | 2 to 10 photos attached to a feed post |

Old drafts infer the format from their media. Explicit Story selection is required. The current Flow upload limit is 25 MB per file. The feed-insights collector skips Stories.

## Standalone apps & Clean Architecture rules

`client/` and `server/` are **100% standalone** apps with separate `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, and `test/` folders (zero cross-imports between `client/` and `server/`). Enforced by `architecture.test.ts` in both apps:

- **Client (`client/src/`):** Feature-based React + Vite (`app/`, `features/{today,trends,persona,studio,publishing,analytics,settings,watermark}/`, `shared/`).
  - Each feature organizes code into subfolders (`api/`, `components/`, `styles/`, `types/`, `utils/`) with a barrel `index.ts`.
  - `shared/` never imports `features/` or `app/`.
  - `features/<name>/` never imports `app/` or another feature's internals (only `@/features/<other>` barrels).
  - `features/watermark/` is only loaded via `@watermark-tab` (`stub.tsx` when `CF_BUILD=1`).
- **Server (`server/src/`):**
  - `app/`: HTTP app (`app.ts`), DI composition root (`build.ts`), runtime contract (`runtime.ts`, `watermark-feature.ts`, `container.ts`)
  - `cli/`: admin & ops CLIs (`init-master-account.ts`, `fetch.ts`, `cf-migrate.ts`, `cf-secrets.ts`, `wrangler.ts`)
  - `node/` & `worker/`: local Node/Solare and Cloudflare Worker entrypoints
  - `modules/<name>/` (`trends`, `persona`, `studio`, `publishing`, `settings`, `shared`, `watermark`):
    - `domain/` has no I/O, no `node:*` imports, and never imports `infra/`, `routes.ts`, or outer `server/src/`.
    - Cross-module imports go only through `server/src/modules/<other>/index.ts`, with an acyclic dependency graph.
    - Pure infra DTOs/models live in `infra/**/model/` subfolders; one class/interface/enum per file across all of `server/src/`.
    - `modules/watermark/` is local-only and never imported by `worker/`, deployed modules, `shared/`, `app/build.ts`, or `app/app.ts`.
- **TypeScript strictness:** Both `client/` and `server/` enforce `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, and zero `any`. Each app's `scripts/lint.mjs` adds the house rules from `AGENTS.md`: inferred locals, explicit types on exported signatures and class fields, `unknown` only when narrowed, and no inline `import("...")` types.

## Manual DI Container (No DI Library)

The server uses plain TypeScript factory functions instead of a reflection-based DI library (such as InversifyJS or TSyringe):

- **Works with pure TypeScript interfaces:** Interfaces are erased at compile time; reflection DI cannot auto-wire them without string/symbol tokens or `abstract class`es. Manual wiring binds ports (`Database`, `MediaStore`, `MetaClient`, `GeminiClient`, `*Repo`) directly with zero tokens.
- **Compile-time safety:** Missing or mismatched dependencies fail in `tsc --noEmit` rather than at runtime.
- **Pure `domain/` layer:** Domain services have zero framework/decorator imports (`@injectable`, `reflect-metadata`).
- **Cloudflare Workers performance:** Zero reflection/graph-resolution overhead on cold starts under the 10 ms free-plan CPU budget.
- **Modular & isolated:** Each feature module exposes a `module.ts` builder (`buildSharedModule`, `buildSettingsModule`, `buildTrendsModule`, `buildPersonaModule`, `buildStudioModule`, `buildPublishingModule`), `buildContainer` composes them, routes accept narrow `*RoutesDeps`, and each entrypoint (`node.ts`, `worker/index.ts`) caches one container instance while tests create isolated in-memory containers.

## Related docs

- [Cloudflare deployment](CLOUDFLARE.md)
- [Database ERD](ERD.md)
