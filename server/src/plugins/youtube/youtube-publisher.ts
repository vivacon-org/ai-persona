import {
  type Issue,
  type PlatformResult,
  PublicationFormat,
  type Publisher,
  type PublishRequest,
} from "@/modules/publishing";
import type { LinkedAccount } from "@/plugins/model/linked-account";
import type { YoutubeClient } from "./youtube-client";
import { YoutubeError } from "./youtube-error";
import { YOUTUBE_UPLOAD_SCOPE } from "./youtube-oauth-provider";
import { YOUTUBE_WATCH_URL } from "./youtube-urls";

const MAX_TITLE: number = 100;
/** YouTube counts bytes here, not characters. */
const MAX_DESCRIPTION_BYTES: number = 5000;
/** People & Blogs. */
const CATEGORY: string = "22";

/** Uploads one vertical video: YouTube shows it as a Short by its shape and length. */
export class YoutubePublisher implements Publisher {
  readonly platform: string = "youtube";
  readonly name: string = "YouTube";
  readonly formats: readonly PublicationFormat[] = [PublicationFormat.REEL];

  constructor(
    private youtubeClient: YoutubeClient,
    private link: Pick<LinkedAccount, "scope"> | null,
  ) {}

  /** A channel linked before the app could upload has not given that permission: it has to be connected again. */
  async ready(): Promise<boolean> {
    if (this.youtubeClient.configured) return true;
    const scope: string = (await this.link?.scope()) ?? "";
    return scope.split(/[\s,]+/).includes(YOUTUBE_UPLOAD_SCOPE);
  }

  check(): Issue[] {
    return [];
  }

  async publish(request: PublishRequest): Promise<PlatformResult> {
    const media: PublishRequest["media"][number] | undefined = request.media[0];
    if (media?.kind !== "video") throw new YoutubeError("YouTube takes videos only.");
    const bytes: Uint8Array = await media.read();
    // The type is in the file's name; what the app accepts is MP4 or MOV.
    const type: string = /\.mov$/i.test(media.url) ? "video/quicktime" : "video/mp4";
    const text: string = request.caption.replace(/[<>]/g, "").trim();
    const id: string = await this.youtubeClient.uploadVideo(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), {
      snippet: { title: titleOf(text), description: withinBytes(text, MAX_DESCRIPTION_BYTES), categoryId: CATEGORY },
      status: {
        privacyStatus: "public",
        selfDeclaredMadeForKids: false,
        containsSyntheticMedia: request.aiLabel,
      },
      ...(request.paidPartnership ? { paidProductPlacementDetails: { hasPaidProductPlacement: true } } : {}),
    });
    return { platform: this.platform, ok: true, id, permalink: YOUTUBE_WATCH_URL + id };
  }
}

/** The first line of the caption, cut at a word. */
export function titleOf(caption: string): string {
  const line: string =
    caption
      .split("\n")
      .map((text) => text.trim())
      .find((text) => text && !/^(#[\p{L}\p{N}_]+\s*)+$/u.test(text)) ?? "";
  if (!line) return "New video";
  if (line.length <= MAX_TITLE) return line;
  const cut: string = line.slice(0, MAX_TITLE - 1);
  return `${(cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : cut).trimEnd()}…`;
}

function withinBytes(text: string, max: number): string {
  const encoder: TextEncoder = new TextEncoder();
  let kept: string = text.slice(0, max);
  while (encoder.encode(kept).length > max) kept = kept.slice(0, -50);
  return kept;
}
