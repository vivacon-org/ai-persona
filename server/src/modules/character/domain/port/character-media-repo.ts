import type { CharacterMedia } from "@/modules/character/domain/entity/character-media";

export interface CharacterMediaRepo {
  /** Oldest first. */
  list(): Promise<CharacterMedia[]>;
  find(id: string): Promise<CharacterMedia | null>;
  save(media: CharacterMedia): Promise<void>;
  remove(id: string): Promise<void>;
}
