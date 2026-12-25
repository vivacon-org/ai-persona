import type { JobKind } from "../protocol.ts";
import { queryDeep } from "./deep-query.ts";
import type { FlowNotices } from "./flow-problem.ts";

export type FoundMedia = { url: string; width: number; height: number };

/** Smaller pictures are icons, avatars and previews of what was uploaded. */
const MIN_SIDE = 512;

function mediaOf(element: Element): FoundMedia | null {
  if (element instanceof HTMLVideoElement)
    return {
      url: element.currentSrc || element.src || element.querySelector("source")?.src || "",
      width: element.videoWidth,
      height: element.videoHeight,
    };
  if (element instanceof HTMLImageElement)
    return { url: element.currentSrc || element.src, width: element.naturalWidth, height: element.naturalHeight };
  return null;
}

/** Every picture or video on the page now, by address. */
export function mediaUrls(page: Document): Set<string> {
  return new Set(queryDeep(page, "img, video").map((element) => mediaOf(element)?.url ?? ""));
}

const PREVIEWS_MS = 3_000;

/**
 * What does not count as the result; call it just before the click that starts the work. After adding pictures it also
 * holds what comes in the first seconds: Flow may show them once more, at another address. No result comes this fast.
 */
export async function notTheResult(
  page: Document,
  picturesAdded: boolean,
  wait: (ms: number) => Promise<void>,
): Promise<ReadonlySet<string>> {
  const urls = mediaUrls(page);
  if (!picturesAdded) return urls;
  await wait(PREVIEWS_MS);
  return new Set([...urls, ...mediaUrls(page)]);
}

/** The new picture or video that was not on the page before; null while there is none. */
export function newMedia(page: Document, kind: JobKind, before: ReadonlySet<string>): FoundMedia | null {
  for (const element of queryDeep(page, kind === "video" ? "video" : "img")) {
    const media = mediaOf(element);
    if (
      media?.url &&
      !before.has(media.url) &&
      Math.min(media.width, media.height) >= (kind === "video" ? 1 : MIN_SIDE)
    )
      return media;
  }
  return null;
}

export type WaitOptions = {
  page: Document;
  kind: JobKind;
  before: ReadonlySet<string>;
  notices: FlowNotices;
  wait: (ms: number) => Promise<void>;
  now: () => number;
};

const TIMEOUT_MS: Record<JobKind, number> = { image: 3 * 60_000, video: 8 * 60_000 };

export async function waitForMedia({ page, kind, before, notices, wait, now }: WaitOptions): Promise<FoundMedia> {
  const end = now() + TIMEOUT_MS[kind];
  let last = "";
  while (now() < end) {
    await wait(1_000);
    notices.check();
    const media = newMedia(page, kind, before);
    // Twice the same address: Flow swaps a preview for the real file.
    if (media && media.url === last) return media;
    last = media?.url ?? "";
  }
  throw new Error("Flow showed no result in time. Look in Flow: it may still come, and may have used credits.");
}
