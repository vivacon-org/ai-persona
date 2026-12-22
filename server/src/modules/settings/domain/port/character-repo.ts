import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";

/** Reads and updates the persona profile. */
export interface CharacterRepo extends CharacterProvider {
  save(text: string): Promise<void>;
  saveLook(text: string): Promise<void>;
}
