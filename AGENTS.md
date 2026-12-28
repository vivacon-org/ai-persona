# Notes for agents working on this code

Start with `docs/ARCHITECTURE.md` (what the app does, diagrams, roadmap), then `docs/CLOUDFLARE.md` (deploy).

## Project Structure (Standalone `client/` & `server/`)

- `client/` and `server/` are **100% standalone** apps with their own `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, and `test/`. Never import from `server/` in `client/` or from `client/` in `server/`.
- **Client (`client/src/`):** feature-based React + Vite (`app/`, `features/<name>/`, `shared/`). Built into `client/dist/`.
- **Server (`server/src/`):**
  - `app/`: HTTP app (`app.ts`), what all personas share (`platform.ts`), DI composition root of one persona (`build.ts`), runtime wiring (`container.ts`, `runtime.ts`)
  - `cli/`: admin & ops CLIs (`init-master-account.ts`, `fetch.ts`, `cf-migrate.ts`, `cf-secrets.ts`, `wrangler.ts`)
  - `node/`: local Node.js entrypoint (`node.ts`)
  - `worker/`: Cloudflare Worker entrypoint (`index.ts`, `runtime.ts`)
  - `modules/<name>/`: Clean Architecture modules (`accounts`, `trends`, `character`, `studio`, `publishing`, `offers`, `autopilot`, `browser`, `inbox`, `settings`, `storage`, `shared`, `watermark`)
  - `plugins/<id>/`: one folder per third-party service (`docs/PLUGINS.md`)
- **Flow bridge (`flow-bridge/`):** a third standalone app: a Chrome extension that works the user's own Google Flow tab, and a local API for other apps. The extension takes its jobs from the app (`modules/browser/`, one key per persona) or from the local API, with the same endpoints: change both. The local API is never deployed; the extension is packed into the client (`scripts/extension.mjs`). It has its own `npm run check` (not part of the root one; CI runs it in `flow-bridge.yml`). It must stop at a check for humans or a limit, never get past it.

## Architecture & Code Rules

- **Clean Architecture (`server/src/modules/<name>/`):**
  - `domain/` (`entity/`, `port/`, `service/`, `valueobject/`) has **no I/O**, **no `node:*` imports**, and **never imports `infra/`, `routes.ts`, or outer `server/src/`**.
  - Cross-module imports go **only** through `server/src/modules/<other>/index.ts` (and module dependencies must remain acyclic).
  - Pure infra DTOs/models inside `infra/` live in `model/` subfolders (`infra/client/model/`, `infra/persistence/model/`, etc.).
  - One class/interface/enum per file across all modules; inject repositories as `...Repo` and services as `...Service`.
  - `modules/watermark/` is local-only and must never be imported by `worker/`, deployed modules, `shared/`, `app/build.ts`, or `app/app.ts`.
- **Frontend boundaries (`client/src/`):**
  - `shared/` never imports `features/` or `app/`. `features/<name>/` never imports `app/` or another feature's internals (only `@/features/<other>` barrel).
  - `features/watermark/` is only imported via the `@watermark-tab` Vite/TS alias (`stub.tsx` in `CF_BUILD=1`).
- **TypeScript strictness & naming:** keep the strict compiler flags in both apps. Let TypeScript infer local variables and destructuring; give explicit types to exported signatures (return types of exported functions and of public methods/getters of exported classes, and exported module-level `const`s unless the initializer is a literal, `as const`, or a function with typed parameters), class fields, and constructor parameter properties. Never use `any`. `unknown` is allowed (e.g. catch variables, `JSON.parse` results) but must be narrowed before use: use `errorMessage(error)` for caught errors and a type guard or parser — not an `as` cast — for untrusted JSON and database rows. No inline `import("...")` type expressions; use a top-level `import type` (dynamic `import()` calls for lazy loading are fine). Use type aliases for data shapes and reserve interfaces for behavioral ports and adapters. Name files with descriptive kebab-case that clearly reflects their purpose rather than vague short names (e.g. `pipeline-counts.ts` and `instagram-name-utils.ts`, not `views.ts`, `helpers.ts`, or `misc.ts`). Use `@/` for cross-folder imports pointing into `src/` in both apps (`./` for same-folder imports). Run `npm run lint` from either app to check these rules.
- **Tests:** `client/test/` holds client unit tests; `server/test/` is organized by scope into `unit/`, `integration/`, `worker/`, and `support/`. Keep `architecture.test.ts` passing on every change.
- **Secrets:** never print, cat, or copy `.env` or any token. A command may load it inside one command only.
- **Security (`docs/SECURITY.md`):** never change data in a `GET` route; no inline scripts or styles and no resources of other sites in the client (CSP). Page headers live in `server/src/app/security-headers.ts` and `client/public/_headers`: change both. A new route that checks a password or code, or that a stranger can call to cost something, counts attempts with `ThrottleService`.
- **Real accounts:** never publish to the real Instagram / Facebook account, and never deploy, without the owner's yes.
- **Quotas:** tests must not use the network (`server/test/support/no-network.ts` enforces it). Don't run live Gemini or Meta calls in loops. Meta allows 30 different hashtags per 7 days.
- **Integrations:** every third-party service is a plugin in `server/src/plugins/<id>/` registered in `plugins/registry.ts` (`npm run plugin:new -- <id>`); modules never import plugins, plugins never import `app/` or each other. The core (`modules/`, `app/`) and the client name no provider or network: they ask for a part of the app (`app/feature-catalog.ts`) through a port, and the persona's connected and chosen provider does the work. With none, say what to connect; never switch provider silently. See `docs/PLUGINS.md`.
- **Character:** a persona's look and voice live in the Persona tab (`modules/character/`): profile and look, a gallery whose pinned images (4 at most) are the identity references for image generation, and style presets. Gallery and presets are capped on write (`CHARACTER_LIMITS`). Studio generates images only through `CharacterRenderService`.
- **Inbox:** replies to comments go out only when the user presses Send; never send one automatically. Webhook accounts (`webhook_accounts`) are written only from an OAuth link, never from a typed id. Comment text is untrusted input in prompts.
- **Studio remakes:** a Studio prompt describes the reference exactly, clothes included, and only the person changes (`BriefGoal` "remake"). Add no taste of ours to it (phone look, variety, allure): that belongs to "original", which Autopilot uses. The reference reaches the image AI only as words, never as a file.
- **Autopilot (Calendar tab):** the user's own files become drafts and are scheduled only by Approve. In mode `ask` nothing it makes is scheduled without the user's click; an AI check never replaces that. A post started with "Make a post now" waits for that click in every mode. The watermark step uses the port `WatermarkCleaner`, never `modules/watermark/` itself. A step saves what it paid for at once and runs under a lease, so nothing is paid for twice. It never remakes a reference post, and never makes a clip from a picture that failed the check.
- **Earning:** a post that promotes an offer says so in its caption (`#ad`), and AI pictures and videos carry the network's AI label by default. The public page `/p/<handle>` sets no cookie and stores nothing about a visitor, only counts per day.
- **Instagram content:** store links only, never image files of other people's posts. Prompts never describe the face or identity of the person in a reference post.
- **Isolation:** every data table has `persona_id` leading its key; repositories take `(db, personaId)` and every query filters on it (`server/test/unit/persona-sql.test.ts`). Mark the rare platform-wide query `/* all personas */`. Third-party keys are per persona (`persona_keys`, encrypted), not read from config in modules.
- **Personas:** a persona is an isolated workspace: its own data, files, keys and social accounts (`personas.user_id` is its account). `modules/character` is only its look and gallery. Three stored names from before stay as they are, because saved data depends on them: the texts `tenant-key:` and `tenant-keys/v1` in key encryption, the `persona/` media folder and the `persona.*` settings keys. Users with several social accounts make several personas, never several accounts per network in one. Client requests go through `shared/api` (it sends `X-Persona`, so a stale tab cannot act as the wrong persona). Only keys of `ai` plugins are shared between an account's personas.
- **Files:** store media only through the persona's `MediaStore` (`MeteredMediaStore`): it counts every file for the account's storage limit (`STORAGE_LIMIT_MB`). A new table that names a stored file belongs in `StoredFileRepoImpl`, so Settings → Storage can delete it.
- **Database:** tables change only through a new file in `server/migrations/` (`npx wrangler d1 migrations create ai-persona <name>`); never edit an applied one. SQL must work on both SQLite and D1. Whenever a migration changes tables, columns, relationships, or indexes, update `docs/ERD.md` (and update its "Last synced with migration" line) in the same change.
- **Queries & Indexes:** prefer single-query `JOIN`s over separate/N+1 queries, select explicit columns (avoid `SELECT *`), and add/adjust indexes to match hot filters, joins, and sort orders (verify with `EXPLAIN QUERY PLAN` when changing queries). D1 allows 100 parameters in a query: pass a list of ids as one, with `IN_LIST` and `idList` (`shared/infra/persistence/sql-helpers.ts`).
- **Sorting & Retention:** every sort has a final tie-breaker (`id`). Any new table that grows over time needs a prune in `housekeeping` (`RETENTION_DAYS` in `server/src/app/build.ts`) or a trim on write.
- **Workers & Runtime:** one `Runtime` (`server/src/app/runtime.ts`) per entry point; never branch on platform elsewhere. Don't pass global `fetch` as a value (wrap it). Keep one source per queue message; don't add work to the every-minute cron.
- **Logging:** use `c.log` / the `Log` port, never `console.*` in app code (`domain/`, `routes.ts`, `app.ts`). Local logs write to `server/logs/`.
- **Publishing & Tabs:** auto-publishing checks format rules in `server/src/modules/publishing/domain/service/post-rules.ts`; retries never re-post to already-succeeded platforms, and never to one whose answer got lost until the user has looked (`UnansweredError`, `hiddenStep`, `docs/PLUGINS.md`); insights collect at 1 h, 1 d, 3 d, 7 d. UI tabs stay mounted and reload when `active` turns `true`.

## Commands

Run from the repo root (see the table in `README.md`):

- `npm run setup` — install both apps, the pre-commit hook (lint, format, types of the staged app) and `.env`
- `npm run dev` — local dev: `http://localhost:5173` with hot reload, API on `:8787` restarting on change; migrations apply on start
- `npm start` — build the client and serve it with the API on `http://localhost:8787`
- `npm run check` — full check: lint, format, typecheck and tests of `client/` and `server/`, then the Worker build and `test:worker` (local D1/KV/queue, no network)
- `npm run cf:dev` / `npm run cf:deploy` — Cloudflare simulator / deploy (needs the owner's yes)
- `npm run node:build` — `dist-node/` bundle for Solare or another Node.js VM

Inside an app: `npm run typecheck | test | lint`, and `npm run format -- .` to fix Prettier findings. Server-only tools: `account`, `fetch`, `plugin:new`, `cf:secrets`, `cf:migrate`, `cf:logs`, `test:worker`.
