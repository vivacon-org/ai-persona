/**
 * Caps for the Persona tab. The gallery and the presets are small hand-made lists, capped on write, so they never need a prune.
 * references: the image model takes input_image_0 to input_image_3.
 */
export const CHARACTER_LIMITS: {
  media: number;
  references: number;
  presets: number;
  presetName: number;
  presetField: number;
  note: number;
  scene: number;
  direction: number;
} = {
  media: 24,
  references: 4,
  presets: 30,
  presetName: 40,
  presetField: 400,
  note: 200,
  scene: 6000,
  direction: 600,
};
