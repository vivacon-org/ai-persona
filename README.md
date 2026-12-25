# AI Persona

Automated AI persona workflow: **find trends → generate prompts & media → check quality → approve → publish on schedule → earn & see insights.**

Built with a standalone React + Vite client (`client/`) and Hono API (`server/`) targeting both local Node.js and Cloudflare Workers (D1, KV/R2, Queues, AI Gateway).

## Workflow

1. **Trends** — Track Instagram sources and automatically fetch and rank high-performing posts on a schedule.
2. **Studio** — Generate persona-ready prompts and drafts via Gemini, attach or generate media.
3. **Calendar** — Add your pictures and videos, approve them, and each post gets its own day. **Make a post now** makes one with a click, and **Autopilot** makes posts for the empty days: it lets an AI check them and waits for your yes.
4. **Watermark** — Strip watermarks from generated images and videos before publishing.
5. **Publish** — Schedule or immediately publish Photos, Reels, Stories, Carousels to Instagram and a Facebook Page, and vertical videos to YouTube, with the networks' AI and ad labels.
6. **Inbox** — Answer Instagram, Facebook and YouTube comments in one list, with AI drafts you approve before they are sent.
7. **Earn** — Keep affiliate links, sponsors and own products, show them on a public link page, promote them in posts, and note what they pay.
8. **Analytics & Insights** — Follow Instagram, Facebook, YouTube and TikTok in one dashboard; posts made with the app are measured after 1 hour, 1 day, 3 days and 7 days.

Anyone can sign up. One account can run up to 10 **personas**: separate workspaces, each with its own character, social accounts, posts and data. Outside services are **plugins**, connected per persona.

## Quick start (Node.js 24+)

Run `npm run setup`, set `APP_SECRET` in the new `.env`, start the app, then log in and add the API keys for the integrations you use in Settings → Connections (they are stored encrypted per user, never in `.env`).

Using the app (for customers): see [docs/USER-GUIDE.md](docs/USER-GUIDE.md).

```sh
npm run setup
npm run dev
```

| Command (repo root) | What it does |
| --- | --- |
| `npm run setup` | Once after cloning: installs `client/` and `server/`, the pre-commit hook, and creates `.env` from `.env.example`. |
| `npm run dev` | Local development. Open `http://localhost:5173`: the page updates as you edit client code (no F5) and the API on `:8787` restarts when server code changes. |
| `npm start` | Production-like local run: builds the client and serves everything on `http://localhost:8787`. No auto reload. |
| `npm run flow` | `npm start` plus the [Flow bridge](flow-bridge/README.md): pictures and videos from your own Google Flow tab. |
| `npm run check` | Everything CI checks: lint, format, types and tests of both apps, plus the local Worker suite. |
| `npm run cf:dev` | The Cloudflare build in the local simulator (local D1, port 8788). |
| `npm run cf:deploy` | Builds, applies migrations to the remote D1 and deploys the Worker. |
| `npm run node:build` | Bundles the app for a Node.js host (Solare or a VM) into `dist-node/`. |

Migrations need no command: the Node server applies new files in `server/migrations/` to its SQLite database when it starts, and `cf:dev` / `cf:deploy` apply them to D1.

PROD:
- Cloudflare Worker: https://ai-persona.celinestudio.workers.dev
- NodeJS VPS: https://celine-studio.duckdns.org:26228

## Documentation

- [User guide](docs/USER-GUIDE.md)
- [How to earn money with it](docs/STRATEGY.md)
- [Architecture and rules](docs/ARCHITECTURE.md)
- [Integration plugins](docs/PLUGINS.md)
- [Google Flow as a provider: local API and Chrome extension](flow-bridge/README.md)
- [Personas and plugins in pictures](docs/multi-tenant-and-plugins.html) (open in a browser)
- [Agent & contributor rules](AGENTS.md)
- [Deployment: Cloudflare and Node.js hosts](docs/CLOUDFLARE.md)
- [Security](docs/SECURITY.md)
- [Database ERD](docs/ERD.md)
