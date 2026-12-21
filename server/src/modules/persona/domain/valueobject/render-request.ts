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
};
