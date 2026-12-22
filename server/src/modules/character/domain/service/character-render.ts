import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { StylePreset } from "@/modules/character/domain/entity/style-preset";
import type { ImageGenerator } from "@/modules/character/domain/port/image-generator";
import type { GeneratedImage, ReferenceImage } from "@/modules/character/domain/valueobject/image-gen";
import { CHARACTER_LIMITS } from "@/modules/character/domain/valueobject/character-limits";
import type { RenderRequest } from "@/modules/character/domain/valueobject/render-request";
import type { CharacterLibraryService } from "./character-library";
import { buildRenderPrompt } from "./character-prompt";

const side: (value: number | undefined, fallback: number) => number = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) && value >= 256 ? Math.min(Math.round(value), 2048) : fallback;

/** Generates a picture of the persona: her pinned reference images, her look, an optional style preset and the scene. */
export class CharacterRenderService {
  constructor(
    private characterLibraryService: CharacterLibraryService,
    private characterProvider: CharacterProvider,
    private imageGenerator: ImageGenerator | null,
  ) {}

  /** False while no image AI is connected. */
  async enabled(): Promise<boolean> {
    return this.imageGenerator !== null && ((await this.imageGenerator.ready?.()) ?? true);
  }

  async render(request: RenderRequest): Promise<GeneratedImage> {
    if (!this.imageGenerator) {
      throw new DomainError("Connect an image AI in Settings → Integrations first.", "unavailable");
    }
    const scene: string = request.scene.trim().slice(0, CHARACTER_LIMITS.scene);
    const preset: StylePreset | null = request.presetId
      ? await this.characterLibraryService.findPreset(request.presetId)
      : null;
    if (request.presetId && !preset) throw new DomainError("This style preset no longer exists", "not_found");
    if (!scene && !preset) throw new DomainError("Describe the scene or pick a style preset");
    const [look, profile, references]: [string, string, ReferenceImage[]] = await Promise.all([
      this.characterProvider.look(),
      this.characterProvider.profile(),
      this.characterLibraryService.references(),
    ]);
    return this.imageGenerator.generate({
      prompt: buildRenderPrompt({
        scene,
        character: look.trim() || profile,
        preset,
        direction: (request.direction ?? "").slice(0, CHARACTER_LIMITS.direction),
        referenceCount: references.length,
        snapshot: request.snapshot === true,
      }),
      references,
      width: side(request.width, 1080),
      height: side(request.height, 1350),
    });
  }
}
