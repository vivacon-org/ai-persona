import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { ImageGenerator } from "./domain/port/image-generator";
import type { PersonaRefStore } from "./domain/port/persona-ref-store";
import { PersonaLibraryService } from "./domain/service/persona-library";
import { PersonaRenderService } from "./domain/service/persona-render";
import { PersonaMediaRepoImpl } from "./infra/persistence/persona-media-repo-impl";
import { StylePresetRepoImpl } from "./infra/persistence/style-preset-repo-impl";

export type PersonaModule = {
  personaLibraryService: PersonaLibraryService;
  personaRenderService: PersonaRenderService;
};

/** What the Persona module needs from the rest of the app. */
export type PersonaModuleDeps = {
  database: Database;
  /** Every repository reads and writes this tenant's rows only. */
  tenantId: string;
  mediaStore: MediaStore;
  personaProvider: PersonaProvider;
  clock: Clock;
  /** The image model; null when none is connected (no Cloudflare AI binding or token). */
  imageGenerator?: ImageGenerator | null;
  /** Local folder of reference images, used while no image is pinned in the Persona tab. */
  folderRefStore?: PersonaRefStore | null;
};

/** Wires the Persona tab: gallery and reference images, style presets, and image generation of the character. */
export function buildPersonaModule(deps: PersonaModuleDeps): PersonaModule {
  const personaLibraryService: PersonaLibraryService = new PersonaLibraryService(
    new PersonaMediaRepoImpl(deps.database, deps.tenantId),
    new StylePresetRepoImpl(deps.database, deps.tenantId),
    deps.mediaStore,
    deps.clock,
    deps.folderRefStore ?? null,
  );
  return {
    personaLibraryService,
    personaRenderService: new PersonaRenderService(
      personaLibraryService,
      deps.personaProvider,
      deps.imageGenerator ?? null,
    ),
  };
}
