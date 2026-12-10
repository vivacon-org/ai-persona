import type { Brief, PromptKind } from "./model";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo or clip, not a production: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image and video models toward the glossy AI look, so they are not used.
 * kind "video" (the reference is a Reel): a short vertical clip for Flow's video model, with action, camera movement and sound.
 */
export function flowPrompt(brief: Brief, characterName: string | null, kind: PromptKind = "image"): string {
  return kind === "video" ? videoPrompt(brief, characterName) : imagePrompt(brief, characterName);
}

const t = (s: string) => s.trim().replace(/[.\s]+$/, ""); // no ".." when the brief ends with a period
const whoIs = (characterName: string | null) => (characterName ? `${characterName} (my saved character)` : "My saved character");
const REALISM = "visible skin texture and pores, faint freckles, a little redness on cheeks and nose, flyaway hairs and frizz, " +
  "small natural asymmetry in face and pose, light phone-camera grain, true-to-life colors";
const AVOID = "studio lighting, airbrushed or glossy skin, plastic look, perfect symmetry, catalog-perfect room, stiff stock-photo smile " +
  "straight at the camera, HDR, oversaturated colors, cinematic color grading";

function imagePrompt(brief: Brief, characterName: string | null): string {
  return [
    `${whoIs(characterName)} in a real, unedited iPhone photo posted on Instagram, vertical 4:5. An everyday snapshot, not a professional shoot.`,
    brief.shot ? `Who took it: ${t(brief.shot)}` : "",
    brief.moment ? `Moment: ${t(brief.moment)}. Caught in the middle of it, not posing for a photoshoot.` : "",
    `Pose: ${t(brief.pose)}`,
    `Outfit: ${t(brief.outfit)}. Real fabric with small wrinkles and natural folds.`,
    `Setting: ${t(brief.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${t(brief.lighting)}. Real light from one clear direction (window, sun or a lamp) with real shadows; a slightly bright window or sky is fine.`,
    `Framing: ${t(brief.camera)}. Phone-camera look: not perfectly centered, a bit tilted or cropped, background softly out of focus.`,
    `Mood: ${t(brief.mood)}`,
    `Realism: ${REALISM}.`,
    `Avoid: ${AVOID}, text, logos, watermarks.`,
    "IMPORTANT: never add a watermark, signature, logo or any text anywhere in the image.",
  ].filter(Boolean).join("\n");
}

function videoPrompt(brief: Brief, characterName: string | null): string {
  const action = brief.action || brief.moment;
  return [
    `${whoIs(characterName)} in a real, unedited vertical 9:16 iPhone video posted as an Instagram Reel, about 10 seconds, ` +
      "one continuous shot with no cuts. An everyday clip, not a professional production.",
    brief.shot ? `Who is filming: ${t(brief.shot)}` : "",
    action ? `Action: ${t(action)}. One smooth, natural movement from start to end, at normal speed.` : "",
    `Starting pose: ${t(brief.pose)}`,
    `Outfit: ${t(brief.outfit)}. Real fabric that moves and folds naturally.`,
    `Setting: ${t(brief.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${t(brief.lighting)}. Real light from one clear direction with real shadows, steady through the whole clip.`,
    `Framing: ${t(brief.camera)}. Phone-camera look: not perfectly centered, background softly out of focus.`,
    `Camera movement: ${brief.cameraMove ? t(brief.cameraMove) : "handheld, following her gently"}. ` +
      "Handheld phone feel with slight natural shake; no drone, dolly, crane or zoom effects.",
    `Sound: ${brief.sound ? t(brief.sound) : "natural ambient sound of the place"}. No music, no voice-over, no added sound effects.`,
    `Mood: ${t(brief.mood)}`,
    `Realism: ${REALISM}; natural body movement, hair and fabric moving with her, the same face and hands in every frame.`,
    `Avoid: ${AVOID}, slow motion, jump cuts, scene changes, morphing or warping, flickering, extra fingers, text, logos, watermarks.`,
    "IMPORTANT: never add a watermark, signature, logo or any text anywhere in the video.",
  ].filter(Boolean).join("\n");
}

export function hashtagsIn(text: string): string[] {
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
}
