import type { GeneratedVideo, GenerateVideoInput, VideoGenerator } from "@/modules/character";
import { toBase64 } from "@/modules/shared/domain/util/base64";
import { MAX_UPLOAD_BYTES } from "@/modules/shared/domain/valueobject/media-item";
import type { MediaQuality } from "@/modules/shared/domain/valueobject/media-quality";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { GOOGLE_AI_BASE, type GeminiInteractions } from "./gemini-interactions";
import type { GeminiFile } from "./model/gemini-file";

const GEMINI_VIDEO_MODEL: string = "gemini-omni-1.2-flash";
/** About $7 a day at most with 10-second clips in 720p, $10 in 1080p (Google's prices of December 2026). */
const GEMINI_VIDEOS_PER_DAY: number = 10;
const SECONDS: { min: number; max: number } = { min: 3, max: 10 };
const POLL_MS: number = 5_000;
const MAX_POLLS: number = 24;
const SIZES: Record<MediaQuality, { resolution: string; width: number; height: number }> = {
  standard: { resolution: "720p", width: 720, height: 1280 },
  best: { resolution: "1080p", width: 1080, height: 1920 },
};

/** Vertical clips with sound that start from a picture, with Google's video model. Needs a key with billing turned on. */
export class GeminiVideoGenerator implements VideoGenerator {
  constructor(
    private apiKey: string,
    private interactions: GeminiInteractions,
    private quality: () => MediaQuality,
    private http: typeof fetch = (input, init) => fetch(input, init),
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async generate({ prompt, firstFrame, seconds }: GenerateVideoInput): Promise<GeneratedVideo> {
    const { resolution, width, height } = SIZES[this.quality()];
    const length: number = Math.min(SECONDS.max, Math.max(SECONDS.min, Math.round(seconds)));
    const { media, interaction } = await this.interactions.create(
      {
        model: GEMINI_VIDEO_MODEL,
        input: [
          { type: "image", mime_type: firstFrame.mimeType, data: toBase64(firstFrame.bytes) },
          { type: "text", text: prompt },
        ],
        // By address and not inside the answer: base64 of a whole video would use far more CPU than a Worker has.
        response_format: { type: "video", aspect_ratio: "9:16", duration: `${length}s`, resolution, delivery: "uri" },
        store: true, // needed for the address; removed below
      },
      "video",
      { models: [GEMINI_VIDEO_MODEL], perDay: GEMINI_VIDEOS_PER_DAY, what: "videos" },
      290_000,
    );
    const file: string = fileName(media.uri);
    try {
      await this.waitFor(file);
      return { bytes: await this.download(file), mimeType: media.mime_type ?? "video/mp4", width, height };
    } finally {
      await this.remove(file);
      await this.interactions.forget(interaction);
    }
  }

  private async waitFor(file: string): Promise<void> {
    for (let poll: number = 0; poll < MAX_POLLS; poll++) {
      if (poll) await this.wait(POLL_MS);
      const response: Response = await this.http(`${GOOGLE_AI_BASE}/${file}`, { headers: this.headers() });
      if (!response.ok) throw new ProviderError(`Video check: HTTP ${response.status}`, "Google Gemini");
      const { state }: GeminiFile = (await response.json()) as GeminiFile;
      if (state === "ACTIVE") return;
      if (state === "FAILED") throw new ProviderError("The video could not be made.", "Google Gemini");
    }
    throw new ProviderError("The video took too long. Try again later.", "Google Gemini");
  }

  private async download(file: string): Promise<Uint8Array> {
    const response: Response = await this.http(`${GOOGLE_AI_BASE}/${file}:download?alt=media`, {
      headers: this.headers(),
    });
    if (!response.ok) throw new ProviderError(`Video download: HTTP ${response.status}`, "Google Gemini");
    if (Number(response.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
      await response.body?.cancel();
      throw new ProviderError("The video is over 25 MB. Choose Standard quality in Settings.", "Google Gemini");
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  /** Google deletes the file itself after 48 hours, so a failure here is not an error for the user. */
  private async remove(file: string): Promise<void> {
    await this.http(`${GOOGLE_AI_BASE}/${file}`, { method: "DELETE", headers: this.headers() }).catch(() => undefined);
  }

  private headers(): Record<string, string> {
    return { "x-goog-api-key": this.apiKey };
  }
}

/** Only the file's id is taken from the answer: the key must never go to another address. */
function fileName(uri: string | undefined): string {
  const id: string | undefined = /\/files\/([\w-]+)(?::download)?(?:\?.*)?$/.exec(uri ?? "")?.[1];
  if (!id) throw new ProviderError("The answer had no video file.", "Google Gemini");
  return `files/${id}`;
}
