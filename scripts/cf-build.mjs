import { buildClient } from "./npm.mjs";

// Cloudflare uses the same client as the local server, built with CF_BUILD=1 (no Watermark tab).
buildClient({ cloudflare: true });
