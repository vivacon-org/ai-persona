import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";

/** Reads and updates the persona profile. */
export interface PersonaRepo extends PersonaProvider {
  save(text: string): Promise<void>;
  saveLook(text: string): Promise<void>;
}
