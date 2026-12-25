import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { ImageGenerator } from "./domain/port/image-generator";
import type { CharacterRefStore } from "./domain/port/character-ref-store";
import type { VideoGenerator } from "./domain/port/video-generator";
import { CharacterLibraryService } from "./domain/service/character-library";
import { CharacterRenderService } from "./domain/service/character-render";
import { CharacterMediaRepoImpl } from "./infra/persistence/character-media-repo-impl";
import { StylePresetRepoImpl } from "./infra/persistence/style-preset-repo-impl";

export type CharacterModule = {
  characterLibraryService: CharacterLibraryService;
  characterRenderService: CharacterRenderService;
};

/** What the character module needs from the rest of the app. */
export type CharacterModuleDeps = {
  database: Database;
  /** Every repository reads and writes this persona's rows only. */
  personaId: string;
  mediaStore: MediaStore;
  characterProvider: CharacterProvider;
  clock: Clock;
  /** The image model; null when there is none. */
  imageGenerator?: ImageGenerator | null;
  /** The video model; null when there is none. */
  videoGenerator?: VideoGenerator | null;
  /** Local folder of reference images, used while no image is pinned in the Persona tab. */
  folderRefStore?: CharacterRefStore | null;
};

/** Wires the Persona tab: gallery and reference images, style presets, and image generation of the character. */
export function buildCharacterModule(deps: CharacterModuleDeps): CharacterModule {
  const characterLibraryService: CharacterLibraryService = new CharacterLibraryService(
    new CharacterMediaRepoImpl(deps.database, deps.personaId),
    new StylePresetRepoImpl(deps.database, deps.personaId),
    deps.mediaStore,
    deps.clock,
    deps.folderRefStore ?? null,
  );
  return {
    characterLibraryService,
    characterRenderService: new CharacterRenderService(
      characterLibraryService,
      deps.characterProvider,
      deps.imageGenerator ?? null,
      deps.videoGenerator ?? null,
    ),
  };
}
