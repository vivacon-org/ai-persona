import type { Hono } from "hono";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { servePublicMedia } from "@/modules/shared/infra/http/public-media";

/**
 * Public finished media for auto-publishing (Instagram / Facebook download from /pub/results/<file>), no login.
 * Register before the SPA catch-all so Meta receives the raw image/video instead of index.html.
 */
export function mountPublicMedia(app: Hono, mediaStore: MediaStore): void {
  app.on(["GET", "HEAD"], "/pub/results/*", (context) =>
    servePublicMedia(context.req.raw, new URL(context.req.url).pathname, mediaStore),
  );
}
