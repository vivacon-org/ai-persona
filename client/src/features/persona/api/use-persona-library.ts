import type { UseQueryResult } from "@tanstack/react-query";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { PersonaLibrary } from "../types";

/** The gallery, the style presets and whether image generation is connected. Shared by the Persona tab and Studio. */
export function usePersonaLibrary(active: boolean, notify: Notify): UseQueryResult<PersonaLibrary, Error> {
  return useApiView<PersonaLibrary>("/api/persona/library", active, notify);
}
