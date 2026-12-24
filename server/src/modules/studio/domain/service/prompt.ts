import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo or clip, not a production: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image and video models toward the glossy AI look, so they are not used.
 * kind "video" (the reference is a Reel): a short vertical clip for Flow's video model that follows the
 * timeline, shots, speech and sound of the reference, played by the persona. A longer video gets one prompt per part.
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

// Many Reels are spoken straight to the camera, so a video prompt does not forbid looking at it.
const AVOID_IN_VIDEO: string =
  "studio lighting, airbrushed or glossy skin, plastic look, perfect symmetry, catalog-perfect room, HDR, " +
  "oversaturated colors, cinematic color grading";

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

/** The line above each part of a video that is longer than one Flow clip. The Studio window splits the prompt at it. */
const partTitle = (part: number, count: number): string => `=== PART ${part} OF ${count} ===`;

function videoPrompt(brief: Brief, characterName: string | null): string {
  const parts: BriefPart[] = brief.parts?.length ? brief.parts : [onlyPart(brief)];
  if (parts.length === 1) return partPrompt(brief, parts[0]!, characterName);
  return parts
    .map((part, index) =>
      [
        partTitle(index + 1, parts.length),
        partPrompt(brief, part, characterName, `Part ${index + 1} of ${parts.length} of one video`),
      ].join("\n"),
    )
    .join("\n\n");
}

/** A brief without parts: one clip made of its own fields. */
function onlyPart(brief: Brief): BriefPart {
  return {
    seconds: 10,
    pose: brief.pose,
    outfit: brief.outfit,
    setting: brief.setting,
    action: brief.action ?? brief.moment ?? "",
    editing: "one continuous shot, no cuts",
    cameraMove: brief.cameraMove ?? "handheld, following her gently",
    sound: brief.sound ?? "music and natural ambient sound that fits the moment",
  };
}

/** One clip. Every part repeats the whole scene, because Flow does not remember the clip before. */
function partPrompt(brief: Brief, part: BriefPart, characterName: string | null, partOf = ""): string {
  const oneShot: boolean = /continuous|no cuts/i.test(part.editing);
  const music: string = partOf
    ? " No background music: it is added once, after the parts are joined."
    : brief.music
      ? ` Music: ${trimTrailingPunctuation(brief.music)}.`
      : "";
  return [
    `${whoIs(characterName)} in a real, unedited vertical 9:16 iPhone video posted as an Instagram Reel, about ${part.seconds} seconds. ` +
      "An everyday clip, not a professional production. Her face, hair and body come only from my saved character.",
    partOf ? `${partOf}: her hair, outfit, the place and the light look the same as in the other parts.` : "",
    brief.concept ? `Idea${partOf ? " of the whole video" : ""}: ${trimTrailingPunctuation(brief.concept)}.` : "",
    brief.shot ? `Who is filming: ${trimTrailingPunctuation(brief.shot)}` : "",
    part.action
      ? `Action: ${trimTrailingPunctuation(part.action)}. Follow this order and timing exactly and add no other gestures.`
      : "",
    `Shots: ${trimTrailingPunctuation(part.editing)}.`,
    part.dialogue ? `Speech, with matching lip movement: ${trimTrailingPunctuation(part.dialogue)}.` : "",
    part.onScreenText
      ? `Text on the video, spelled exactly like this, large and easy to read, never over her face: ${trimTrailingPunctuation(part.onScreenText)}.`
      : "",
    `Starting pose: ${trimTrailingPunctuation(part.pose)}`,
    `Outfit: ${trimTrailingPunctuation(part.outfit)}. Real fabric that moves and folds naturally.`,
    `Setting: ${trimTrailingPunctuation(part.setting)}. A real, lived-in place with everyday details, not a staged showroom.`,
    `Light: ${trimTrailingPunctuation(brief.lighting)}. Real light from one clear direction with real shadows.`,
    `Framing: ${trimTrailingPunctuation(brief.camera)}. Phone-camera look, background softly out of focus.`,
    `Camera movement: ${trimTrailingPunctuation(part.cameraMove)}. It looks filmed on a phone; no drone or crane effects.`,
    `Sound: ${trimTrailingPunctuation(part.sound)}.${music}`,
    `Mood: ${trimTrailingPunctuation(brief.mood)}`,
    `Realism: ${REALISM}; natural body movement, hair and fabric moving with her, the same face and hands in every frame.`,
    `Avoid: ${AVOID_IN_VIDEO}${oneShot ? ", jump cuts, scene changes" : ""}, morphing or warping, flickering, extra fingers, ` +
      `${part.onScreenText ? "any other text" : "captions or text"}, watermarks.`,
    "IMPORTANT: never add a watermark in the video.",
  ]
    .filter(Boolean)
    .join("\n");
}
