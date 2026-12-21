import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import { compress } from "hono/compress";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Bundled build (client/dist next to the bundle) first, then the repo layout (server/src/node → client/dist). */
const DIST_CANDIDATES: string[] = [
  join(import.meta.dirname, "client/dist"),
  join(import.meta.dirname, "../../../client/dist"),
];

/** Serves the built web client (hashed /assets/* cached for a year) with an index.html SPA fallback. Register last. */
export function mountClientAssets(app: Hono): void {
  const dist: string | undefined = DIST_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!dist) return;
  app.use("/assets/*", async (context, next) => {
    await next();
    if (context.res.ok) context.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("/assets/*", compress());
  app.use("/*", serveStatic({ root: dist }));
  app.get("*", serveStatic({ path: join(dist, "index.html") }));
}
