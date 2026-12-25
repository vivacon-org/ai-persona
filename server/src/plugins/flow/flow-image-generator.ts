import type { GeneratedImage, GenerateImageInput, ImageGenerator } from "@/modules/character";
import { imageSizeOf, type ImageSize } from "@/modules/shared/domain/util/image-size";
import type { FlowBridgeClient } from "./flow-bridge-client";
import type { BridgeMedia } from "./model/bridge-media";

const MAX_REFERENCES: number = 4;
const TIMEOUT_MS: number = 240_000;
/** Between 4:5 (posts) and 9:16 (Stories and the first picture of a Reel). */
const TALL_RATIO: number = 1.6;

/** Pictures of the persona made in the user's Flow tab, with the format of the steps recorded for this shape. */
export class FlowImageGenerator implements ImageGenerator {
  constructor(private client: FlowBridgeClient) {}

  async generate({ prompt, references, width, height }: GenerateImageInput): Promise<GeneratedImage> {
    const media: BridgeMedia = await this.client.make({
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
