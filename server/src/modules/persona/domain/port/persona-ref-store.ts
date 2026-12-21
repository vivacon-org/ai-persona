import type { ReferenceImage } from "@/modules/persona/domain/valueobject/image-gen";

/** Reference images kept outside the app (a local folder). Used only while no image is pinned in the Persona tab. */
export interface PersonaRefStore {
  list(limit?: number): Promise<ReferenceImage[]>;
}
