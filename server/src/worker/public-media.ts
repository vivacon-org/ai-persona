import type { MediaStore } from "../modules/shared/domain/port/media-store";
import { contentType } from "../modules/shared/infra/storage/cloud-media-store";

/** Public Flow results are the media URLs supplied to the publishing APIs. */
export async function servePublicMedia(request: Request, pathname: string, mediaStore: MediaStore): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  let key: string;
  let media: Uint8Array<ArrayBuffer>;
  try {
    key = decodeURIComponent(pathname.slice("/pub/".length));
    media = new Uint8Array(await mediaStore.read(key));
  } catch {
    return new Response(null, { status: 404 });
  }
  const headers: import("undici-types").Headers = new Headers({
    "Content-Type": contentType(key),
    "Cache-Control": "public, max-age=86400",
    "Accept-Ranges": "bytes",
    "Content-Length": String(media.length),
  });
  if (request.method === "HEAD") return new Response(null, { headers });
  const range: string | null = request.headers.get("Range");
  if (!range) return new Response(media, { headers });

  const match: RegExpExecArray | null = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (match && (match[1] || match[2])) {
    const start: number = match[1] ? Number(match[1]) : Math.max(0, media.length - Number(match[2]));
    const end: number = match[1] && match[2] ? Math.min(Number(match[2]), media.length - 1) : media.length - 1;
    if (start <= end && Number.isSafeInteger(start) && Number.isSafeInteger(end)) {
      headers.set("Content-Range", `bytes ${start}-${end}/${media.length}`);
      headers.set("Content-Length", String(end - start + 1));
      return new Response(media.subarray(start, end + 1), { status: 206, headers });
    }
  }
  return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${media.length}` } });
}
