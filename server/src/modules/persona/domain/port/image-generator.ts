import type { GenerateImageInput, GeneratedImage } from "@/modules/persona/domain/valueobject/image-gen";

export interface ImageGenerator {
  generate(input: GenerateImageInput): Promise<GeneratedImage>;
}
