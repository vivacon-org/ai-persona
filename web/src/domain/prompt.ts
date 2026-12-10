import type { Brief } from "./model";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo, not a photoshoot: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image models toward the glossy AI look, so they are not used.
 */
export function flowPrompt(brief: Brief, characterName: string | null): string {
  const t = (s: string) => s.trim().replace(/[.\s]+$/, ""); // no ".." when the brief ends with a period
  const who = characterName ? `${characterName} (my saved character)` : "My saved character";
  return [
    `${who} in a real, unedited iPhone photo posted on Instagram, vertical 4:5. An everyday snapshot, not a professional shoot.`,
    brief.shot ? `Who took it: ${t(brief.shot)}` : "",
    brief.moment ? `Moment: ${t(brief.moment)}. Caught in the middle of it, not posing for a photoshoot.` : "",
    `Pose: ${t(brief.pose)}`,
    `Outfit: ${t(brief.outfit)}. Real fabric with small wrinkles and natural folds.`,
    `Setting: ${t(brief.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${t(brief.lighting)}. Real light from one clear direction (window, sun or a lamp) with real shadows; a slightly bright window or sky is fine.`,
    `Framing: ${t(brief.camera)}. Phone-camera look: not perfectly centered, a bit tilted or cropped, background softly out of focus.`,
    `Mood: ${t(brief.mood)}`,
    "Realism: visible skin texture and pores, faint freckles, a little redness on cheeks and nose, flyaway hairs and frizz, " +
      "small natural asymmetry in face and pose, light phone-camera grain, true-to-life colors.",
    "Avoid: studio lighting, airbrushed or glossy skin, plastic look, perfect symmetry, catalog-perfect room, stiff stock-photo smile " +
      "straight at the camera, HDR, oversaturated colors, cinematic color grading, text, logos, watermarks.",
    "IMPORTANT: never add a watermark, signature, logo or any text anywhere in the image.",
  ].filter(Boolean).join("\n");
}

export function hashtagsIn(text: string): string[] {
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
}
