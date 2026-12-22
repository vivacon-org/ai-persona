import type { GenerateImageInput, GeneratedImage } from "@/modules/character/domain/valueobject/image-gen";

export interface ImageGenerator {
  /** False while no provider can do it. Left out: always ready. */
  ready?(): Promise<boolean>;
  generate(input: GenerateImageInput): Promise<GeneratedImage>;
  /** A free call that shows whether the credentials work (Settings → Test). */
  check?(): Promise<string>;
}
