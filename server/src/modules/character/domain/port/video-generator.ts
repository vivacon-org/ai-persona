import type { GeneratedVideo, GenerateVideoInput } from "@/modules/character/domain/valueobject/video-gen";

export interface VideoGenerator {
  /** False while no provider can do it. Left out: always ready. */
  ready?(): Promise<boolean>;
  generate(input: GenerateVideoInput): Promise<GeneratedVideo>;
}
