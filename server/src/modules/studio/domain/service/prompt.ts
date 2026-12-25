import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo or clip, not a production: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image and video models toward the glossy AI look, so they are not used.
 * That is for references that are phone pictures themselves. Any other look (a studio photo, a comic, an animation) is kept.
 * kind "video" (the reference is a Reel): a short vertical clip for Flow's video model that follows the
 * timeline, shots, speech and sound of the reference, played by the persona. A longer video gets one prompt per part.
 */
export function flowPrompt(brief: Brief, characterName: string | null, kind: PromptKind = "image"): string {
  return kind === "video" ? videoPrompt(brief, characterName) : imagePrompt(brief, characterName);
}

export const trimTrailingPunctuation: (text: string) => string = (text: string) => text.trim().replace(/[.\s]+$/, ""); // no ".." when the brief ends with a period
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

/** The style of the reference in one line; "" for an everyday phone picture, which has its own wording. */
export function styleLine({ medium, style }: Brief): string {
  if (!medium || !style) return "";
  const text: string = trimTrailingPunctuation(style);
  return medium === "art"
    ? `Art style: ${text}. Everything is made in this one style, her face, skin and hair too.`
    : `Photo style: ${text}. Keep this light, color, contrast and finish.`;
}

/** What kind of video it is, such as "a real, unedited vertical 9:16 iPhone video". */
export function videoKind({ medium }: Brief): string {
  if (medium === "art") return "an animated vertical 9:16 video, not a real-life recording,";
  return medium === "photo" ? "a real vertical 9:16 video" : "a real, unedited vertical 9:16 iPhone video";
}

export const ORIGINAL_DESIGN: string =
  "She and everything around her are original designs, not a known character, costume or emblem.";
const ART_AVOID: string = "photo look, real skin texture, a mix of styles, known characters, emblems, speech bubbles";

/** A look of its own is kept as it is: none of the phone wording, which would turn it into a snapshot. */
function styledImagePrompt(brief: Brief, characterName: string | null): string {
  const art: boolean = brief.medium === "art";
  const line = (label: string, text: string | undefined): string =>
    text ? `${label}: ${trimTrailingPunctuation(text)}.` : "";
  return [
    art
      ? `${whoIs(characterName)} as the only main character of an artwork, vertical 4:5. Not a photo.`
      : `${whoIs(characterName)} in a real photo, vertical 4:5.`,
    styleLine(brief),
    art
      ? "Who she is: an adult woman with the face shape, hair and body of my saved character, remade in this style. Pictures of her only show who she is: do not copy their photo look."
      : "",
    line("Moment", brief.moment),
    line("Pose", brief.pose),
    line("Outfit", brief.outfit),
    line("Setting", brief.setting),
    line("Light", brief.lighting),
    `${line("Framing", brief.camera)} One single picture that fills the whole frame.`,
    line("Mood", brief.mood),
    art ? ORIGINAL_DESIGN : "Realism: real skin with pores, real fabric, natural proportions.",
    `Avoid: ${art ? ART_AVOID : "waxy or plastic skin, a drawn or 3D look"}, several panels, extra fingers, text, logos, watermarks.`,
    "IMPORTANT: never add a watermark in the image.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** What the picture must look like up close: skin and fabric, or one drawn style all over. */
export function finishOf({ medium, look }: Brief): string {
  if (medium === "art") return "Finish: the same art style in every frame";
  return `Realism: ${medium || look ? "real skin and fabric texture" : REALISM}`;
}

export function avoidInVideo({ medium, look }: Brief): string {
  if (medium === "art") return ART_AVOID;
  return medium || look ? "airbrushed skin, plastic look" : AVOID_IN_VIDEO;
}

function imagePrompt(brief: Brief, characterName: string | null): string {
  if (styleLine(brief)) return styledImagePrompt(brief, characterName);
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
  const parts: BriefPart[] = brief.parts?.[0]?.shots ? brief.parts : [onlyPart(brief)];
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

/** A brief without shots (older ideas): one take made of its own fields. */
export function onlyPart(brief: Brief): BriefPart {
  return {
    seconds: 10,
    shots: [
      {
        start: 0,
        end: 10,
        cut: true,
        pose: brief.pose,
        action: brief.action ?? brief.moment ?? "",
        outfit: brief.outfit,
        cameraAngle: brief.camera,
        cameraDistance: "",
        frameTop: "",
        frameBottom: "",
        composition: "",
        background: brief.setting,
        cameraMove: brief.cameraMove ?? "handheld, following her gently",
        sound: brief.sound ?? "music and natural ambient sound that fits the moment",
      },
    ],
  };
}

const clock = (seconds: number): string => {
  const [whole = "0", tenths]: string[] = String(Math.round((seconds % 60) * 10) / 10).split(".");
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${whole.padStart(2, "0")}${tenths ? "." + tenths : ""}`;
};

/** One line per field, only when it says something new: a line that is not repeated has not changed. */
function shotLines(shot: VideoShot, before: VideoShot | undefined): string[] {
  const line = (
    label: string,
    key: "cameraAngle" | "cameraDistance" | "frameTop" | "frameBottom" | "composition" | "background" | "outfit",
  ): string => (shot[key] && shot[key] !== before?.[key] ? `${label}: ${trimTrailingPunctuation(shot[key])}.` : "");
  return [
    `[${clock(shot.start)}-${clock(shot.end)}] ${!before ? "First shot" : shot.cut ? "CUT to a new shot" : "Same take, no cut"}`,
    line("Camera height and angle", "cameraAngle"),
    line("Camera distance", "cameraDistance"),
    line("Upper edge of the picture", "frameTop"),
    line("Lower edge of the picture, lowest visible part of her", "frameBottom"),
    line("Place in the frame", "composition"),
    `Camera movement: ${trimTrailingPunctuation(shot.cameraMove)}.`,
    line("Background", "background"),
    before ? line("Outfit changes to", "outfit") : "",
    !before || shot.cut ? `Starting pose: ${trimTrailingPunctuation(shot.pose)}.` : "",
    shot.action ? `Action: ${trimTrailingPunctuation(shot.action)}.` : "",
    shot.dialogue ? `Speech, with matching lip movement: ${trimTrailingPunctuation(shot.dialogue)}.` : "",
    `Sound: ${trimTrailingPunctuation(shot.sound)}.`,
  ].filter(Boolean);
}

/**
 * One clip as a shot list. Every part repeats the whole scene, because Flow does not remember the clip before. Camera,
 * background and light are only what the reference has: a fixed phrase here (a blurred background, a handheld camera)
 * would override it and make every video look the same.
 */
function partPrompt(brief: Brief, part: BriefPart, characterName: string | null, partOf = ""): string {
  const { shots }: BriefPart = part;
  const oneTake: boolean = !shots.slice(1).some((shot) => shot.cut);
  return [
    `${whoIs(characterName)} in ${videoKind(brief)} posted as an Instagram Reel, about ${part.seconds} seconds. ` +
      "Her face, hair and body come only from my saved character.",
    styleLine(brief),
    brief.medium === "art" ? ORIGINAL_DESIGN : "",
    brief.writtenFrom === "video" && brief.medium !== "art"
      ? "This is an exact remake of an existing video. The only change is the person: everything else, the camera, place, light, clothes, " +
        "movements, timing and cuts, is as written here. Do not improve, simplify or restyle it."
      : "",
    partOf ? `${partOf}: her hair, outfit, the place and the light look the same as in the other parts.` : "",
    brief.concept ? `Idea${partOf ? " of the whole video" : ""}: ${trimTrailingPunctuation(brief.concept)}.` : "",
    brief.shot ? `Who is filming: ${trimTrailingPunctuation(brief.shot)}.` : "",
    `Outfit: ${trimTrailingPunctuation(shots[0]?.outfit ?? brief.outfit)}. ${brief.medium === "art" ? "It moves and folds naturally" : "Real fabric that moves and folds naturally"}.`,
    `Light: ${trimTrailingPunctuation(brief.lighting)}.`,
    brief.look ? `Picture: ${trimTrailingPunctuation(brief.look)}.` : "",
    `Mood: ${trimTrailingPunctuation(brief.mood)}.`,
    partOf
      ? "No background music: it is added once, after the parts are joined."
      : brief.music
        ? `Music: ${trimTrailingPunctuation(brief.music)}.`
        : "",
    `\nSHOT LIST (${oneTake ? "one continuous take, no cuts" : "cut exactly where it says CUT"}). Follow the camera, the background, the order ` +
      "and the timing exactly. Add no other gestures, camera moves or objects. What is not mentioned again stays the same.",
    ...shots.flatMap((shot, index) => shotLines(shot, shots[index - 1])),
    `\n${finishOf(brief)}; natural body movement, hair and fabric moving with her, the same face and hands in every frame.`,
    `Avoid: ${avoidInVideo(brief)}${oneTake ? ", jump cuts, scene changes" : ""}, morphing or warping, flickering, extra fingers, ` +
      "captions, subtitles, text overlays, stickers, watermarks.",
    "IMPORTANT: never add a watermark in the video.",
  ]
    .filter(Boolean)
    .join("\n");
}
