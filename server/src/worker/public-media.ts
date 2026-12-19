import type { MediaStore } from "../modules/shared/domain/port/media-store";
import { contentType } from "../modules/shared/infra/storage/cloud-media-store";

const PUBLIC_PREFIX: string = "/pub/";
const CACHE_SECONDS: number = 86_400; // 1 day

/**
 * Serves finished Flow media at `/pub/results/<file>` with no login required so publishing APIs
 * (Instagram / Facebook) can download it directly.
 *
 * Supports:
 * - `GET` / `HEAD` (other methods return `405`)
 * - HTTP `Range: bytes=...` requests (`206 Partial Content`, or `416` if the range is invalid)
 * - Missing / malformed paths return `404`
 */
export async function servePublicMedia(request: Request, pathname: string, mediaStore: MediaStore): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  let key: string;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    key = decodeURIComponent(pathname.slice(PUBLIC_PREFIX.length));
    bytes = new Uint8Array(await mediaStore.read(key));
  } catch {
    return new Response(null, { status: 404 });
  }

  const headers: Headers = new Headers({
    "Content-Type": contentType(key),
    "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
    "Accept-Ranges": "bytes",
    "Content-Length": String(bytes.length),
  });

  if (request.method === "HEAD") {
    return new Response(null, { headers });
  }

  const rangeHeader: string | null = request.headers.get("Range");
  if (!rangeHeader) return new Response(bytes, { headers });

  const byteRange: ByteRange | null = parseByteRange(rangeHeader, bytes.length);
  if (!byteRange) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
  }

  headers.set("Content-Range", `bytes ${byteRange.start}-${byteRange.end}/${bytes.length}`);
  headers.set("Content-Length", String(byteRange.end - byteRange.start + 1));
  return new Response(bytes.subarray(byteRange.start, byteRange.end + 1), { status: 206, headers });
}

type ByteRange = { start: number; end: number };

/** Parses a single HTTP `Range: bytes=start-end` header against `totalBytes`, or returns `null` if invalid. */
function parseByteRange(header: string, totalBytes: number): ByteRange | null {
  const match: RegExpExecArray | null = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;

  const startText: string | undefined = match[1];
  const endText: string | undefined = match[2];
  const start: number = startText ? Number(startText) : Math.max(0, totalBytes - Number(endText));
  const end: number = startText && endText ? Math.min(Number(endText), totalBytes - 1) : totalBytes - 1;

  if (start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  return { start, end };
}
