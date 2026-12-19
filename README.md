# AI Persona

Automated AI persona workflow: **find trends → generate prompts & media → remove watermarks → schedule publication & see insights.**

Built with a standalone React + Vite client (`client/`) and Hono API (`server/`) targeting both local Node.js and Cloudflare Workers (D1, KV/R2, Queues, AI Gateway).

## Workflow

1. **Trends** — Track Instagram sources and automatically fetch and rank high-performing posts on a schedule.
2. **Studio** — Generate persona-ready prompts and drafts via Gemini, attach or generate media.
3. **Watermark** — Strip watermarks from generated images and videos before publishing.
4. **Publish** — Schedule or immediately publish Photos, Reels, Stories, Carousels to Instagram / Facebook / Youtube / Tiktok.
5. **Analytics & Insights** — Track post performance of the connected accounts at 1h, 1d, 3d, and 7d via a unified social dashboard for all platforms.

## Quick start (Node.js 24+)

Copy `.env.example` to `.env` at the project root, set `APP_SECRET`, and add credentials for the integrations you use.

```sh
cd scripts && .\install-server
```

The app runs at `http://localhost:8787`.

PROD:
- Cloudflare Worker: https://ai-persona.celinestudio.workers.dev
- NodeJS VPS: https://celine-studio.duckdns.org:26228

## Documentation

- [Architecture and rules](docs/ARCHITECTURE.md)
- [Agent & contributor rules](AGENTS.md)
- [Cloudflare deployment](docs/CLOUDFLARE.md)
- [Database ERD](docs/ERD.md)
