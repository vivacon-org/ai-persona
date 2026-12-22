import type { StylePreset } from "@/modules/character/domain/entity/style-preset";

const clean: (text: string) => string = (text: string) => text.trim().replace(/[.\s]+$/, "");

/** The filled-in parts of a preset, one per line. */
function presetLines(preset: StylePreset): string[] {
  return [
    preset.mood.trim() ? `Mood: ${clean(preset.mood)}.` : "",
    preset.wardrobe.trim() ? `Wardrobe: ${clean(preset.wardrobe)}.` : "",
    preset.setting.trim() ? `Setting: ${clean(preset.setting)}.` : "",
    preset.camera.trim() ? `Light and camera: ${clean(preset.camera)}.` : "",
  ].filter(Boolean);
}

/** Note for the AI that writes the Studio brief: keep the idea of the reference post, dress and stage it in this style. */
export function presetNote(preset: StylePreset): string {
  return [
    `Style preset "${preset.name}": keep the reusable idea of the reference, but let outfit, setting, lighting and mood follow this style.`,
    ...presetLines(preset),
  ].join("\n");
}

const SNAPSHOT: string =
  "A real, unedited phone photo posted on Instagram: an everyday snapshot, not a professional shoot. " +
  "Natural skin texture, real light from one direction, not perfectly centered. No text, logos or watermarks.";

/**
 * The full prompt for the image model: who she is (reference images and her look), the style preset, then the scene.
 * The image model reads short prompts best, so the look is used when it is filled in and the long profile only as a fallback.
 */
export function buildRenderPrompt(parts: {
  scene: string;
  character: string;
  preset?: StylePreset | null;
  direction?: string;
  referenceCount?: number;
  snapshot?: boolean;
}): string {
  const scene: string = parts.scene.trim();
  const character: string = parts.character.trim();
  const direction: string = (parts.direction ?? "").trim();
  const references: number = parts.referenceCount ?? 0;
  const style: string[] = parts.preset ? presetLines(parts.preset) : [];
  const blocks: string[] = [
    references > 0
      ? references === 1
        ? "Keep the exact same woman as in the reference image (input_image_0): same face, hair and body."
        : `Keep the exact same woman as in the reference images (input_image_0 to input_image_${references - 1}): same face, hair and body.`
      : "",
    character ? `Character description:\n${character}` : "",
    parts.preset && style.length
      ? `Style "${parts.preset.name}" (it wins over conflicting details in the scene):\n${style.join("\n")}`
      : "",
    scene ? `Scene & photo instructions:\n${scene}` : "",
    direction ? `Extra direction: ${direction}` : "",
    parts.snapshot ? SNAPSHOT : "",
  ].filter(Boolean);
  // Nothing but the scene: send it as it is.
  return blocks.length === 1 && scene ? scene : blocks.join("\n\n");
}
