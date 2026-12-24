import type { VideoDownloader } from "@/modules/studio";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import { readRemote } from "@/modules/shared/infra/storage/read-remote";

const POST_LINK: RegExp = /^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([\w-]+)/;
const VIDEO_HOST: RegExp = /\.(?:cdninstagram\.com|fbcdn\.net)$/;
const PAGE_DATA: RegExp = /<script\b[^>]*type="application\/json"[^>]*>([^<]+)<\/script>/g;
const MAX_PAGE_BYTES: number = 8 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

/** Without Accept the page has no video; without any User-Agent (Workers send none) it is an "unsupported browser" page. */
const PAGE_HEADERS: Record<string, string> = { Accept: "text/html", "User-Agent": "ai-client" };

/**
 * Reads the video of a public Reel from its public page: the Graph API leaves out the file of many Reels (licensed
 * music, downloads turned off). No login, cookies or keys, so a private post does not work, and one page per call.
 * Instagram may change the page at any time: then this throws, and Studio asks for the file.
 */
export class InstagramVideoDownloader implements VideoDownloader {
  constructor(private http: typeof fetch = (input, init) => fetch(input, init)) {}

  handles(link: string): boolean {
    return POST_LINK.test(link.trim());
  }

  async locate(link: string): Promise<string> {
    const code: string | undefined = POST_LINK.exec(link.trim())?.[1];
    if (!code) throw new DomainError("This is not the link of an Instagram Reel");
    const page: Response = await this.get(`https://www.instagram.com/p/${code}/`, { headers: PAGE_HEADERS });
    const html: string = new TextDecoder().decode(await readRemote(page, MAX_PAGE_BYTES));
    const url: string | null = videoUrl(html, code);
    if (!url)
      throw new DomainError(
        "Instagram shows no video for this link without a login: the post may be private, deleted, a photo or a carousel. Add the video file instead.",
        "unavailable",
      );
    return url;
  }

  async download(link: string, maxBytes: number): Promise<Uint8Array> {
    const url: string = await this.locate(link);
    // "manual": a redirect counts as a failure (Workers do not know "error"), so only the checked server is read.
    const video: Uint8Array = await readRemote(await this.get(url, { redirect: "manual" }), maxBytes);
    if (new TextDecoder("latin1").decode(video.subarray(4, 8)) !== "ftyp")
      throw new DomainError("Instagram did not send a video. Try again, or add the video file.", "unavailable");
    return video;
  }

  private async get(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await this.http(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new DomainError(`Instagram could not be reached (${errorMessage(error)}). Try again.`, "unavailable");
    }
    if (response.ok) return response;
    await response.body?.cancel();
    throw new DomainError(
      response.status === 429
        ? "Instagram refuses more downloads for now. Try later, or add the video file."
        : `Instagram refused the download (HTTP ${response.status}). Add the video file instead.`,
      "unavailable",
    );
  }
}

/** The video of the post `code` in the page's own data (the page also lists other posts); null when it is not there. */
function videoUrl(html: string, code: string): string | null {
  for (const [, json] of html.matchAll(PAGE_DATA)) {
    if (!json?.includes("video_versions") || !json.includes(code)) continue;
    try {
      const url: string | null = findVideo(JSON.parse(json), code);
      if (url) return url;
    } catch {
      // not JSON: the next block may be
    }
  }
  return null;
}

function findVideo(value: unknown, code: string): string | null {
  if (typeof value !== "object" || value === null) return null;
  if ("code" in value && value.code === code && "video_versions" in value && Array.isArray(value.video_versions)) {
    const first: unknown = value.video_versions[0];
    if (typeof first === "object" && first !== null && "url" in first && isVideoUrl(first.url)) return first.url;
  }
  for (const child of Object.values(value)) {
    const url: string | null = findVideo(child, code);
    if (url) return url;
  }
  return null;
}

/** Only Instagram's own file servers, whatever the page says. */
function isVideoUrl(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const { protocol, hostname }: URL = new URL(value);
  return protocol === "https:" && VIDEO_HOST.test(hostname);
}
