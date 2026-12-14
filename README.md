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

- **Client (`client/src/`):** Feature-based React + Vite. Features use `api/`, `components/`, `enums/`, `hooks/`, `styles/`, `types/`, and `utils/` as needed. Shared components, hooks, enums, types, and utilities live in `shared/`. Tab views use TanStack Query and styles compile from SCSS.
- **Server (`server/src/`):** Clean Architecture modular monolith (`app/`, `cli/`, `node/`, `worker/`, `modules/<name>/{domain,infra}`, `server/migrations/`).
- **Standards & rules:** Both apps enforce architecture boundaries with their own tests. Use explicit TypeScript annotations for variables and class fields, and type aliases for data shapes. Reserve interfaces for behavioral contracts.

## Docs & checks

- [Architecture and rules](docs/ARCHITECTURE.md)
- [Agent & contributor rules](AGENTS.md)
- [Cloudflare deployment](docs/CLOUDFLARE.md)
- [Local video watermark setup](docs/WATERMARK.md)

Run `node scripts/cf-check.mjs` to run all typechecks, client tests, server unit/integration/architecture tests, Cloudflare client build, and local Worker tests.

Run `node scripts/install-git-hooks.mjs` from the repository root once per checkout. The pre-commit hook runs lint, Prettier checks, strict typechecking, and tests for both apps. Run `yarn format .` inside either app to apply Prettier, or `yarn precommit` to run its checks directly. CI runs the same lint, format, type, and test checks plus the local Worker suite.
