# Notes for agents working on this code

Start with `docs/ARCHITECTURE.md` (what the app does, diagrams, roadmap), then `docs/CLOUDFLARE.md` (deploy).

## Project Structure (Standalone `client/` & `server/`)
- `client/` and `server/` are **100% standalone** apps with their own `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, and `test/`. Never import from `server/` in `client/` or from `client/` in `server/`.
- **Client (`client/src/`):** feature-based React + Vite (`app/`, `features/<name>/`, `shared/`). Built into `client/dist/`.
- **Server (`server/src/`):**
  - `app/`: HTTP app (`app.ts`), DI composition root (`build.ts`), runtime wiring (`container.ts`, `runtime.ts`)
  - `cli/`: admin & ops CLIs (`account.ts`, `cli.ts`, `cf-migrate.ts`, `cf-secrets.ts`, `wrangler.ts`)
  - `node/`: local Node.js entrypoint (`node.ts`)
  - `worker/`: Cloudflare Worker entrypoint (`index.ts`, `public-media.ts`, `runtime.ts`)
  - `modules/<name>/`: Clean Architecture modules (`trends`, `studio`, `publishing`, `settings`, `shared`, `watermark`)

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
- **TypeScript strictness & naming:** both `client/tsconfig.json` and `server/tsconfig.json` enforce `strict` (including all sub-flags), `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `forceConsistentCasingInFileNames`, and zero `any` (enforced by `server/test/unit/architecture.test.ts`; `noPropertyAccessFromIndexSignature` stays `false` for readability). Use clear, descriptive variable and parameter names (avoid single-letter names outside numeric loop indices).
- **Tests:** `client/test/` holds client unit tests; `server/test/` is organized by scope into `unit/`, `integration/`, `worker/`, and `support/`. Keep `architecture.test.ts` passing on every change.
- **Secrets:** never print, cat, or copy `.env` or any token. A command may load it inside one command only.
- **Real accounts:** never publish to the real Instagram / Facebook account, and never deploy, without the owner's yes.
- **Quotas:** tests must not use the network (`server/test/no-network.ts` enforces it). Don't run live Gemini or Meta calls in loops. Meta allows 30 different hashtags per 7 days.
- **Instagram content:** store links only, never image files of other people's posts. Prompts never describe the face or identity of the person in a reference post.
- **Database:** tables change only through a new file in `server/migrations/` (`npx wrangler d1 migrations create ai-persona <name>`); never edit an applied one. SQL must work on both SQLite and D1.
- **Sorting & Retention:** every sort has a final tie-breaker (`id`). Any new table that grows over time needs a prune in `housekeeping` (`RETENTION_DAYS` in `server/src/app/build.ts`) or a trim on write.
- **Workers & Runtime:** one `Runtime` (`server/src/app/runtime.ts`) per entry point; never branch on platform elsewhere. Don't pass global `fetch` as a value (wrap it). Keep one source per queue message; don't add work to the every-minute cron.
- **Logging:** use `c.log` / the `Log` port, never `console.*` in app code (`domain/`, `routes.ts`, `app.ts`). Local logs write to `server/logs/`.
- **Publishing & Tabs:** auto-publishing checks format rules in `server/src/modules/publishing/domain/service/post-rules.ts`; retries never re-post to already-succeeded platforms; insights collect at 1 h, 1 d, 3 d, 7 d. UI tabs stay mounted and reload when `active` turns `true`.

## Commands
- `node scripts/cf-check.mjs` — full check: `client/` typecheck + tests, `server/` typecheck + unit/integration/architecture tests + `build:cf` + `test:worker` (local D1/KV/queue, no network)
- `cd client && npm run dev | build | typecheck | test` — client dev server, build into `client/dist/`, types, unit tests
- `cd server && npm run dev | start | typecheck | test | test:worker | run cf:dev` — server dev/start on `http://localhost:8787`, tests, Cloudflare simulator
- `scripts/install-server.sh` (macOS) / `scripts/install-server.bat` (Windows) — install/restart local background server (kills existing process on `WEB_PORT` / `8787` first)

After a code change, rebuild `client/` (`npm run build`) and restart `server/`.
