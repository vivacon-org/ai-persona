import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";
import { shapeWords } from "./picture-shape";

/**
 * Prompt to paste into Google Flow, where the character is already saved.
 * Written to look like a real phone photo or clip, not a production: words like "photorealistic", "cinematic",
 * "85mm", "bokeh" or "perfect" push image and video models toward the glossy AI look, so they are not used.
 * That is for original ideas in the look of a phone picture. Any other look (a studio photo, a comic, an animation) is kept, and
 * a remake adds nothing at all to what the reference shows.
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

const ORIGINAL_DESIGN: string =
  "She and everything around her are original designs, not a known character, costume or emblem.";
const REMAKE_DESIGN: string = "She is my own character, not a known character, costume or emblem.";
/** What a drawn picture needs besides its style; "" for everything photographed or filmed. */
export function designLine(brief: Brief): string {
  if (brief.medium !== "art") return "";
  return isRemake(brief) ? REMAKE_DESIGN : ORIGINAL_DESIGN;
}

export const line = (label: string, text: string | undefined): string =>
  text?.trim() ? `${label}: ${trimTrailingPunctuation(text)}.` : "";

/** The same picture or video again, with only the person replaced. Older briefs say so only by the video they followed. */
export const isRemake = ({ remake, writtenFrom }: Brief): boolean => remake ?? writtenFrom === "video";

const OTHERS_SHOWN = {
  picture: "Show every one of them",
  video: "Show each of them when and where it says so",
  firstFrame: "Show only those who are there at second 0",
} as const;
/** Everybody else in a remake. With faces of their own: an image AI likes to give the saved face to all of them. */
export function othersLine({ others }: Brief, shown: keyof typeof OTHERS_SHOWN): string {
  const text: string = line("Other people with her", others);
  return (
    text &&
    `${text} ${OTHERS_SHOWN[shown]}, as other adults with a face, hair and body of their own: never her face twice.`
  );
}
/** Said in the first line too: an image AI that reads of one person there draws one. */
const together = ({ others }: Brief): string =>
  others?.trim() ? " together with the other people described below" : "";

const REMAKE_KEEPS: Record<PromptKind, string> = {
  image: "the clothes, accessories, pose, place, objects, light, colors and framing",
  video: "the camera, place, light, clothes, movements, timing and cuts",
};
/** Without this the AI "improves" the scene; "" for an original idea. */
export function remakeLine(brief: Brief, kind: PromptKind): string {
  if (!isRemake(brief)) return "";
  const change: string = brief.others?.trim()
    ? "one person, who is now my saved character: everything else, the other people,"
    : "the person: everything else,";
  return (
    `This is an exact remake of an existing ${kind === "video" ? "video" : "picture"}. The only change is ${change} ` +
    `${REMAKE_KEEPS[kind]}, is as written here. Do not improve, simplify or restyle it.`
  );
}

export const SAME_CLOTHES: string =
  "Exactly these clothes, colors and accessories: nothing added, changed or left out.";
const ART_PERSON: string =
  "Who she is: an adult woman with the face shape, hair and body of my saved character, remade in this style. Pictures of her only show who she is: do not copy their photo look.";
const ART_AVOID: string = "photo look, real skin texture, a mix of styles, known characters, emblems, speech bubbles";

/** A look of its own is kept as it is: none of the phone wording, which would turn it into a snapshot. */
function styledImagePrompt(brief: Brief, characterName: string | null): string {
  const art: boolean = brief.medium === "art";
  return [
    art
      ? `${whoIs(characterName)} as the only main character of an artwork, vertical 4:5. Not a photo.`
      : `${whoIs(characterName)} in a real photo, vertical 4:5.`,
    styleLine(brief),
    art ? ART_PERSON : "",
    line("Moment", brief.moment),
    line("Pose", brief.pose),
    line("Outfit", brief.outfit),
    line("Setting", brief.setting),
    line("Light", brief.lighting),
    `${line("Framing", brief.camera)} One single picture that fills the whole frame.`,
    line("Mood", brief.mood),
    ...pictureEnd(brief),
  ]
    .filter(Boolean)
    .join("\n");
}

function pictureEnd(brief: Brief): string[] {
  const art: boolean = brief.medium === "art";
  return [
    art ? designLine(brief) : "Realism: real skin with pores, real fabric, natural proportions.",
    `Avoid: ${art ? ART_AVOID : "waxy or plastic skin, a drawn or 3D look"}, several panels, extra fingers, text, logos, watermarks.`,
    "IMPORTANT: never add a watermark in the image.",
  ];
}

/** The reference again with the persona in it: only what was seen, in its own shape, with no taste of ours. */
function remakeImagePrompt(brief: Brief, characterName: string | null): string {
  const art: boolean = brief.medium === "art";
  const what: string = art ? "an artwork, not a photo" : brief.medium ? "a real photo" : "a real, unedited phone photo";
  const others: string = othersLine(brief, "picture");
  return [
    `${whoIs(characterName)}${together(brief)} in ${what}, ${shapeWords(brief.size)}.`,
    remakeLine(brief, "image"),
    art ? ART_PERSON : "Her face, hair and body come only from my saved character.",
    styleLine(brief),
    line("Who took it", brief.shot),
    line("Moment", brief.moment),
    line(others ? "Her pose" : "Pose", brief.pose),
    `${line(others ? "Her outfit" : "Outfit", brief.outfit)} ${SAME_CLOTHES}`,
    others,
    line("Place", brief.setting),
    line("Light", brief.lighting),
    line("Picture", brief.look),
    `${line("Framing", brief.camera)} One single picture that fills the whole frame.`,
    line("Mood", brief.mood),
    ...pictureEnd(brief),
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
  if (isRemake(brief)) return remakeImagePrompt(brief, characterName);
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
  const changed = (
    label: string,
    key: "cameraAngle" | "cameraDistance" | "frameTop" | "frameBottom" | "composition" | "background" | "outfit",
  ): string => (shot[key] === before?.[key] ? "" : line(label, shot[key]));
  return [
    `[${clock(shot.start)}-${clock(shot.end)}] ${!before ? "First shot" : shot.cut ? "CUT to a new shot" : "Same take, no cut"}`,
    changed("Camera height and angle", "cameraAngle"),
    changed("Camera distance", "cameraDistance"),
    changed("Upper edge of the picture", "frameTop"),
    changed("Lower edge of the picture, lowest visible part of her", "frameBottom"),
    changed("Place in the frame", "composition"),
    `Camera movement: ${trimTrailingPunctuation(shot.cameraMove)}.`,
    changed("Background", "background"),
    before ? changed("Outfit changes to", "outfit") : "",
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
    `${whoIs(characterName)}${together(brief)} in ${videoKind(brief)} posted as an Instagram Reel, about ${part.seconds} seconds. ` +
      "Her face, hair and body come only from my saved character.",
    styleLine(brief),
    designLine(brief),
    remakeLine(brief, "video"),
    partOf ? `${partOf}: her hair, outfit, the place and the light look the same as in the other parts.` : "",
    brief.concept ? `Idea${partOf ? " of the whole video" : ""}: ${trimTrailingPunctuation(brief.concept)}.` : "",
    brief.shot ? `Who is filming: ${trimTrailingPunctuation(brief.shot)}.` : "",
    `Outfit: ${trimTrailingPunctuation(shots[0]?.outfit ?? brief.outfit)}. ${brief.medium === "art" ? "It moves and folds naturally" : "Real fabric that moves and folds naturally"}.` +
      (isRemake(brief) ? ` ${SAME_CLOTHES}` : ""),
    othersLine(brief, "video"),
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
