/**
 * One picture the owner uploaded to illustrate the character (Persona tab).
 * Pinned images (reference) are sent to the image model so the generated woman keeps the same face and body.
 */
export type CharacterMedia = {
  id: string;
  kind: "image" | "video";
  file: string;
  note: string;
  reference: boolean;
  width: number | null;
  height: number | null;
  bytes: number | null;
  createdAt: number;
};
