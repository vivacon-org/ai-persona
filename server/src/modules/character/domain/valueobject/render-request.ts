import type { ReferenceImage } from "./image-gen";

/** One image to generate of the persona. */
export type RenderRequest = {
  /** What happens in the picture: a Studio prompt, or a free idea typed in the Persona tab. */
  scene: string;
  presetId?: string | null;
  /** A last-minute instruction for this picture only. */
  direction?: string;
  width?: number;
  height?: number;
  /** A free idea has no photo instructions of its own: add the everyday phone-photo look. */
  snapshot?: boolean;
  /** Another picture of the same series: its outfit, place and light are kept. */
  sameShoot?: ReferenceImage;
};
