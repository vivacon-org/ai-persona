# AI Persona

Find Instagram trends, generate prompts for Google Flow, review the result, and publish to Instagram or a Facebook Page.

## Quick start (Node.js 24+)

Copy `.env.example` to `.env` at the project root, set `APP_SECRET`, and add credentials for the integrations you use.

```sh
cd client && npm install && npm run build
cd ../server && npm install && npm run account && npm start
```

Open [http://localhost:8787](http://localhost:8787).

## Project structure & standards

`client/` and `server/` are **100% standalone** apps with separate `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, and `test/` folders (zero cross-imports).

- **Client (`client/src/`):** Feature-based React + Vite (`app/`, `features/{today,trends,studio,publishing,settings,watermark}/`, `shared/`).
- **Server (`server/src/`):** Clean Architecture modular monolith (`app/`, `cli/`, `node/`, `worker/`, `modules/<name>/{domain,infra}`, `server/migrations/`).
- **Standards & rules:** All architectural boundaries, strict TypeScript rules, and conventions are documented in [AGENTS.md](AGENTS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and automatically enforced by [server/test/unit/architecture.test.ts](server/test/unit/architecture.test.ts).

## Docs & checks

- [Architecture and rules](docs/ARCHITECTURE.md)
- [Agent & contributor rules](AGENTS.md)
- [Cloudflare deployment](docs/CLOUDFLARE.md)
- [Local video watermark setup](docs/WATERMARK.md)

Run `node scripts/cf-check.mjs` to run all typechecks, client tests, server unit/integration/architecture tests, Cloudflare client build, and local Worker tests.
