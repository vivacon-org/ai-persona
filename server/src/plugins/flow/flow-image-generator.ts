import type { BrowserJobs, BrowserMedia } from "@/modules/browser";
import type { GeneratedImage, GenerateImageInput, ImageGenerator } from "@/modules/character";
import { imageSizeOf, type ImageSize } from "@/modules/shared/domain/util/image-size";
import { FLOW } from "./flow-service";

const MAX_REFERENCES: number = 4;
const TIMEOUT_MS: number = 240_000;
/** Between 4:5 (posts) and 9:16 (Stories and the first picture of a Reel). */
const TALL_RATIO: number = 1.6;

/** Pictures of the persona made in the user's Flow tab, with the format of the steps recorded for this shape. */
export class FlowImageGenerator implements ImageGenerator {
  constructor(private browserJobs: BrowserJobs) {}

  async generate({ prompt, references, width, height }: GenerateImageInput): Promise<GeneratedImage> {
    const media: BrowserMedia = await this.browserJobs.make({
      service: FLOW,
      kind: "image",
      prompt,
      pictures: references.slice(0, MAX_REFERENCES),
      timeoutMs: TIMEOUT_MS,
      tall: height / width >= TALL_RATIO,
    });
    const size: ImageSize = imageSizeOf(media.bytes) ?? {
      width: media.width ?? width,
      height: media.height ?? height,
    };
    return { bytes: media.bytes, mimeType: media.mimeType, ...size };
  }
}
