import type { GeneratedImage, GenerateImageInput, ImageGenerator } from "@/modules/character";
import { fromBase64, toBase64 } from "@/modules/shared/domain/util/base64";
import { imageSizeOf, type ImageSize } from "@/modules/shared/domain/util/image-size";
import type { MediaQuality } from "@/modules/shared/domain/valueobject/media-quality";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import type { GeminiInteractions } from "./gemini-interactions";

const GEMINI_IMAGE_MODELS: Record<MediaQuality, string> = {
  standard: "gemini-nano-banana-3",
  best: "gemini-3-pro-image",
};
/** About $3 a day at most with the standard model, $8 with the best one (Google's prices of December 2026). */
export const GEMINI_IMAGES_PER_DAY: number = 60;
/** Both models keep the likeness of one person from up to this many pictures. */
const MAX_REFERENCES: number = 4;
const RATIOS: readonly (readonly [number, number])[] = [
  [1, 1],
  [2, 3],
  [3, 2],
  [3, 4],
  [4, 3],
  [4, 5],
  [5, 4],
  [9, 16],
  [16, 9],
];

/** Pictures of the persona with Google's image models: 2K JPEG, ready to post. Needs a key with billing turned on. */
export class GeminiImageGenerator implements ImageGenerator {
  constructor(
    private interactions: GeminiInteractions,
    private quality: () => MediaQuality,
  ) {}

  async generate(input: GenerateImageInput): Promise<GeneratedImage> {
    const { media } = await this.interactions.create(
      {
        model: GEMINI_IMAGE_MODELS[this.quality()],
        input: [
          { type: "text", text: input.prompt },
          ...input.references
            .slice(0, MAX_REFERENCES)
            .map(({ bytes, mimeType }) => ({ type: "image", mime_type: mimeType, data: toBase64(bytes) })),
        ],
        response_format: {
          type: "image",
          mime_type: "image/jpeg",
          aspect_ratio: nearestRatio(input.width, input.height),
          image_size: "2K",
        },
        store: false,
      },
      "image",
      { models: Object.values(GEMINI_IMAGE_MODELS), perDay: GEMINI_IMAGES_PER_DAY, what: "pictures" },
      180_000,
    );
    if (!media.data) throw new ProviderError("The picture came back empty.", "Google Gemini");
    const bytes: Uint8Array<ArrayBuffer> = fromBase64(media.data);
    const size: ImageSize = imageSizeOf(bytes) ?? { width: input.width, height: input.height };
    return { bytes, mimeType: media.mime_type ?? "image/jpeg", ...size };
  }
}

/** The shape the model offers that is closest to the size asked for, such as "4:5". */
export function nearestRatio(width: number, height: number): string {
  const wanted: number = Math.log(width / height);
  const [best = [1, 1]] = [...RATIOS].sort(
    (a, b) => Math.abs(Math.log(a[0] / a[1]) - wanted) - Math.abs(Math.log(b[0] / b[1]) - wanted),
  );
  return best.join(":");
}
