import type { Brief, PromptKind } from "../valueobject/brief";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo or clip, not a production: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image and video models toward the glossy AI look, so they are not used.
 * kind "video" (the reference is a Reel): a short vertical clip for Flow's video model, with action, camera movement and sound.
 */
export function flowPrompt(brief: Brief, characterName: string | null, kind: PromptKind = "image"): string {
  return kind === "video" ? videoPrompt(brief, characterName) : imagePrompt(brief, characterName);
}

const trimTrailingPunctuation: (text: string) => string = (text: string) => text.trim().replace(/[.\s]+$/, ""); // no ".." when the brief ends with a period
const whoIs: (characterName: string | null) => string = (characterName: string | null) =>
  characterName ? `${characterName} (my saved character)` : "My saved character";
const REALISM: string =
  "visible skin texture and pores, faint freckles, a little redness on cheeks and nose, flyaway hairs and frizz, " +
  "small natural asymmetry in face and pose, light phone-camera grain, true-to-life colors";
const AVOID: string =
  "studio lighting, airbrushed or glossy skin, plastic look, perfect symmetry, catalog-perfect room, stiff stock-photo smile " +
  "straight at the camera, HDR, oversaturated colors, cinematic color grading";

function imagePrompt(brief: Brief, characterName: string | null): string {
  return [
    `${whoIs(characterName)} in a real, unedited iPhone photo posted on Instagram, vertical 4:5. An everyday snapshot, not a professional shoot.`,
    brief.shot ? `Who took it: ${trimTrailingPunctuation(brief.shot)}` : "",
    brief.moment
      ? `Moment: ${trimTrailingPunctuation(brief.moment)}. Caught in the middle of it, not posing for a photoshoot.`
      : "",
    `Pose: ${trimTrailingPunctuation(brief.pose)}`,
    `Outfit: ${trimTrailingPunctuation(brief.outfit)}. Real fabric with small wrinkles and natural folds.`,
    `Setting: ${trimTrailingPunctuation(brief.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${trimTrailingPunctuation(brief.lighting)}. Real light from one clear direction (window, sun or a lamp) with real shadows; a slightly bright window or sky is fine.`,
    `Framing: ${trimTrailingPunctuation(brief.camera)}. Phone-camera look: not perfectly centered, a bit tilted or cropped, background softly out of focus.`,
    `Mood: ${trimTrailingPunctuation(brief.mood)}`,
    `Realism: ${REALISM}.`,
    `Avoid: ${AVOID}, text, logos, watermarks.`,
    "IMPORTANT: never add a watermark in the image.",
  ]
    .filter(Boolean)
    .join("\n");
}

function videoPrompt(brief: Brief, characterName: string | null): string {
  const action: string | undefined = brief.action || brief.moment;
  return [
    `${whoIs(characterName)} in a real, unedited vertical 9:16 iPhone video posted as an Instagram Reel, about 10 seconds, ` +
      "one continuous shot with no cuts. An everyday clip, not a professional production.",
    brief.shot ? `Who is filming: ${trimTrailingPunctuation(brief.shot)}` : "",
    action
      ? `Action: ${trimTrailingPunctuation(action)}. One smooth, natural movement from start to end, at normal speed.`
      : "",
    `Starting pose: ${trimTrailingPunctuation(brief.pose)}`,
    `Outfit: ${trimTrailingPunctuation(brief.outfit)}. Real fabric that moves and folds naturally.`,
    `Setting: ${trimTrailingPunctuation(brief.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${trimTrailingPunctuation(brief.lighting)}. Real light from one clear direction with real shadows, steady through the whole clip.`,
    `Framing: ${trimTrailingPunctuation(brief.camera)}. Phone-camera look: not perfectly centered, background softly out of focus.`,
    `Camera movement: ${brief.cameraMove ? trimTrailingPunctuation(brief.cameraMove) : "handheld, following her gently"}. ` +
      "Handheld phone feel with slight natural shake; no drone, dolly, crane or zoom effects.",
    `Sound: ${brief.sound ? trimTrailingPunctuation(brief.sound) : "music and natural ambient sound that fits the moment"}.`,
    `Mood: ${trimTrailingPunctuation(brief.mood)}`,
    `Realism: ${REALISM}; natural body movement, hair and fabric moving with her, the same face and hands in every frame.`,
    `Avoid: ${AVOID}, slow motion, jump cuts, scene changes, morphing or warping, flickering, extra fingers, watermarks.`,
    "IMPORTANT: never add a watermark in the video.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function hashtagsIn(text: string): string[] {
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((match) => (match[1] ?? "").toLowerCase()).filter(Boolean);
}
