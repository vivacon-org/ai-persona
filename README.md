# AI Persona

Find Instagram trends, generate prompts for Google Flow, review the result, and publish to Instagram or a Facebook Page.

## Quick start (Node.js 24+)

Copy `.env.example` to `.env` at the project root, set `APP_SECRET`, and add credentials for the integrations you use.

```sh
cd client && npm install && npm run build
cd ../server && npm install && npm run account && npm start
```

Open [http://localhost:8787](http://localhost:8787).

## Language

Choose **Language** at the bottom of the sidebar to switch between **English (US)** and **Tiếng Việt**. English (US) is the default. The interface updates immediately and remembers your selection in the browser.

## Project structure & standards

`client/` and `server/` are standalone apps. Each has its own dependencies, TypeScript configuration, source, and tests.

- **Client.** React and Vite organize the UI into `app/`, `features/`, and `shared/` under `client/src/`. Use lowercase kebab-case filenames and public `index.ts` entry points for shared and cross-feature imports. Tab views use TanStack Query for request caching and deduplication, and styles use nested SCSS. [Client architecture test](client/test/architecture.test.ts)
- **Server.** The Hono API runs through separate local Node.js and Cloudflare Worker entry points. Feature modules separate domain logic from infrastructure, wire dependencies via per-module `module.ts` builders with narrow route deps, and use `kebab-case` filenames with `PascalCase` types. On Windows, local watermark processing launches native executables (`ANTIGRAVITY_CLI` / `WATERMARK_PYTHON` point to `agy.exe` / `python.exe`). [Server architecture test](server/test/unit/architecture.test.ts) · [Watermark setup](docs/WATERMARK.md)
- **TypeScript.** Both apps require explicit variable and class-field annotations and use type aliases for data shapes. Server interfaces represent behavioral contracts.

### Editing UI translations

Update the matching entries in both catalogs. After adding, renaming, or removing a key, regenerate the typed constants from the repository root. Use the generated constants in UI code, for example `tr(I18N_KEYS.LANGUAGE)`. Lint checks that both catalogs have matching keys and interpolation placeholders. [English (US)](client/src/shared/i18n/en-us.json) · [Vietnamese](client/src/shared/i18n/vi.json)

```sh
npm --prefix client run i18n:keys
```

## Development checks

Install the Git hook once per checkout. The hook runs lint, Prettier checks, strict typechecking, and tests for both apps before Git creates a commit.

```sh
node scripts/install-git-hooks.mjs
```

Run these commands from the repository root to check lint or reproduce the full CI/CD check locally.

```sh
npm --prefix client run lint
npm --prefix server run lint
node scripts/cf-check.mjs
```

The full check includes the Cloudflare client build and tests against a local Worker. Inside either app directory, run `npm run format -- .` to apply Prettier or `npm run precommit` to run that app's pre-commit checks.

## Documentation

- [Architecture and rules](docs/ARCHITECTURE.md)
- [Agent & contributor rules](AGENTS.md)
- [Cloudflare deployment](docs/CLOUDFLARE.md)
- [Local video watermark setup](docs/WATERMARK.md)
