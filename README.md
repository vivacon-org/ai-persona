# AI Persona

Find Instagram trends, generate prompts for Google Flow, review the result, and publish to Instagram or a Facebook Page.

## Quick start (Node.js 24+)

Copy `.env.example` to `.env` at the project root, set `APP_SECRET`, and add credentials for the integrations you use.

```sh
cd client && npm install && npm run build
cd ../server && npm install && npm run account && npm start
```

Open [http://localhost:8787](http://localhost:8787).

## Documentation

- [Architecture and rules](docs/ARCHITECTURE.md)
- [Agent & contributor rules](AGENTS.md)
- [Cloudflare deployment](docs/CLOUDFLARE.md)
- [Local video watermark setup](docs/WATERMARK.md)
