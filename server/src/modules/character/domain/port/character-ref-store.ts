import type { ReferenceImage } from "@/modules/character/domain/valueobject/image-gen";

/** Reference images kept outside the app (a local folder). Used only while no image is pinned in the Persona tab. */
export interface CharacterRefStore {
  list(limit?: number): Promise<ReferenceImage[]>;
}
