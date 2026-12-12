# AI Persona

Find Instagram trends, generate prompts for Google Flow, review the result, and publish to Instagram or a Facebook Page.

```sh
cd web
npm ci
npm run account
yarn start
```

Use Node.js 24 or newer. Copy `.env.example` to `.env` at the project root, set `APP_SECRET`, and add credentials for the integrations you use. `yarn start` rebuilds the client and starts the local server. [Open the app](http://localhost:8787).

- [Architecture and request flows](web/docs/ARCHITECTURE.md)
- [Cloudflare deployment and separate watermark service](web/docs/CLOUDFLARE.md)
- [Local video watermark setup](web/docs/WATERMARK.md)

Run `npm test` for the app, `npm run test:worker` for the Cloudflare runtime, and `yarn format .` to format the web project.
