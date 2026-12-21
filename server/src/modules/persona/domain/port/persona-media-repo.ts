import type { PersonaMedia } from "@/modules/persona/domain/entity/persona-media";

export interface PersonaMediaRepo {
  /** Oldest first. */
  list(): Promise<PersonaMedia[]>;
  find(id: string): Promise<PersonaMedia | null>;
  save(media: PersonaMedia): Promise<void>;
  remove(id: string): Promise<void>;
}
