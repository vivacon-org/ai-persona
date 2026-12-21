import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { StylePreset } from "@/modules/persona/domain/entity/style-preset";
import type { ImageGenerator } from "@/modules/persona/domain/port/image-generator";
import type { GeneratedImage, ReferenceImage } from "@/modules/persona/domain/valueobject/image-gen";
import { PERSONA_LIMITS } from "@/modules/persona/domain/valueobject/persona-limits";
import type { RenderRequest } from "@/modules/persona/domain/valueobject/render-request";
import type { PersonaLibraryService } from "./persona-library";
import { buildRenderPrompt } from "./persona-prompt";

const side: (value: number | undefined, fallback: number) => number = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) && value >= 256 ? Math.min(Math.round(value), 2048) : fallback;

/** Generates a picture of the persona: her pinned reference images, her look, an optional style preset and the scene. */
export class PersonaRenderService {
  constructor(
    private personaLibraryService: PersonaLibraryService,
    private personaProvider: PersonaProvider,
    private imageGenerator: ImageGenerator | null,
  ) {}

  /** False when no image model is connected (no Cloudflare AI binding or token). */
  enabled(): boolean {
    return this.imageGenerator !== null;
  }

  async render(request: RenderRequest): Promise<GeneratedImage> {
    if (!this.imageGenerator) {
      throw new DomainError(
        "Cloudflare image generation is not configured (set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN locally, or deploy with the AI binding).",
      );
    }
    const scene: string = request.scene.trim().slice(0, PERSONA_LIMITS.scene);
    const preset: StylePreset | null = request.presetId
      ? await this.personaLibraryService.findPreset(request.presetId)
      : null;
    if (request.presetId && !preset) throw new DomainError("This style preset no longer exists", "not_found");
    if (!scene && !preset) throw new DomainError("Describe the scene or pick a style preset");
    const [look, profile, references]: [string, string, ReferenceImage[]] = await Promise.all([
      this.personaProvider.look(),
      this.personaProvider.profile(),
      this.personaLibraryService.references(),
    ]);
    return this.imageGenerator.generate({
      prompt: buildRenderPrompt({
        scene,
        character: look.trim() || profile,
        preset,
        direction: (request.direction ?? "").slice(0, PERSONA_LIMITS.direction),
        referenceCount: references.length,
        snapshot: request.snapshot === true,
      }),
      references,
      width: side(request.width, 1080),
      height: side(request.height, 1350),
    });
  }
}
