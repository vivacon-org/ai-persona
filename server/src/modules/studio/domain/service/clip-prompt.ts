import type { Brief } from "@/modules/studio/domain/valueobject/brief";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
import {
  avoidInVideo,
  designLine,
  finishOf,
  isRemake,
  line,
  onlyPart,
  othersLine,
  remakeLine,
  SAME_CLOTHES,
  styleLine,
  trimTrailingPunctuation,
  videoKind,
} from "./prompt";
import { PART_SECONDS } from "./video-parts";

/** Shorter than this, nothing can happen in a clip. */
const MIN_SECONDS: number = 4;

/**
 * A clip is made in two steps: a picture of its first moment (firstFramePrompt), which can be checked and made again
 * for little money, and then its movement (motionPrompt). Unlike flowPrompt, the character is not saved at the
 * provider: who she is comes from the persona's reference pictures, and after that from the first frame itself.
 */

/** The shots up to the first cut: one picture can only start one take. */
function openingTake(brief: Brief): VideoShot[] {
  const { shots } = brief.parts?.[0]?.shots?.length ? brief.parts[0] : onlyPart(brief);
  const cut: number = shots.findIndex((shot, index) => index > 0 && shot.cut);
  return cut === -1 ? shots : shots.slice(0, cut);
}

/** How long the clip is, in whole seconds. */
export function clipSeconds(brief: Brief): number {
  return Math.min(PART_SECONDS.max, Math.max(MIN_SECONDS, Math.round(openingTake(brief).at(-1)?.end ?? 0)));
}

const styleLines = (brief: Brief): string[] => [styleLine(brief), designLine(brief), remakeLine(brief, "video")];

/** An original phone clip has the full list of what makes it look real, also when its colors are described. A remake has only its own look. */
function plain(brief: Brief): Brief {
  if (isRemake(brief)) return brief;
  const { look: _look, ...rest }: Brief = brief;
  return rest;
}

export function firstFramePrompt(brief: Brief): string {
  const shot: VideoShot | undefined = openingTake(brief)[0];
  return [
    `One sharp still: the very first frame of ${videoKind(brief)} posted as an Instagram Reel. ` +
      (brief.medium || isRemake(brief) ? "" : "An everyday moment, not a professional shoot. ") +
      "The picture fills the whole frame: no collage, no borders, no phone or app around it.",
    ...styleLines(brief),
    line("Who is filming", brief.shot),
    line("Pose", shot?.pose ?? brief.pose),
    line("About to happen, not yet visible", shot?.action),
    line("Outfit", shot?.outfit ?? brief.outfit) + (isRemake(brief) ? ` ${SAME_CLOTHES}` : ""),
    othersLine(brief, "firstFrame"),
    line("Place, from near to far", shot?.background ?? brief.setting),
    line("Light", brief.lighting),
    line("Picture", brief.look),
    line("Camera height and angle", shot?.cameraAngle ?? brief.camera),
    line("Camera distance", shot?.cameraDistance),
    line("Upper edge of the picture", shot?.frameTop),
    line("Lower edge of the picture, lowest visible part of her", shot?.frameBottom),
    line("Place in the frame", shot?.composition),
    line("Mood", brief.mood),
    `${finishOf(plain(brief))}.`,
    `Avoid: ${avoidInVideo(plain(brief))}, extra fingers, motion blur on her face, captions, text, logos, watermarks.`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function motionPrompt(brief: Brief): string {
  const shots: VideoShot[] = openingTake(brief);
  const seconds: number = clipSeconds(brief);
  const spoken: boolean = shots.some((shot) => shot.dialogue);
  return [
    "The attached picture is the first frame of the video. Keep the woman, her face, hair, body and clothes, the place, the light and the colors exactly as in it, in every frame.",
    `This is ${videoKind(brief)} ${seconds} seconds long, posted as an Instagram Reel. One single continuous shot: no scene cuts, no transitions, no zoom jumps.`,
    ...styleLines(brief),
    line("Idea", brief.concept),
    line("Who is filming", brief.shot),
    othersLine(brief, "video"),
    ...shots.map((shot, index) => {
      const end: number = index === shots.length - 1 ? seconds : Math.min(seconds, shot.end);
      return [
        `[${shot.start}-${end}s] ${trimTrailingPunctuation(shot.action || shot.pose)}.`,
        line("Camera movement", shot.cameraMove),
        line("Speech, with matching lip movement", shot.dialogue),
        line("Sound", shot.sound),
      ]
        .filter(Boolean)
        .join(" ");
    }),
    spoken ? "" : "Nobody speaks.",
    brief.music ? line("Music, quiet and in the background", brief.music) : "No music.",
    line("Mood", brief.mood),
    `Natural weight and speed of movement, hair and fabric moving with her, ${brief.medium === "art" ? "the same art style" : "real skin texture"}, the same face and hands in every frame.`,
    `Avoid: ${avoidInVideo(plain(brief))}, slow motion, morphing or warping, flickering, extra fingers, ${brief.others ? "people or objects not described here" : "new people or objects"}, captions, subtitles, text overlays, stickers, logos, watermarks.`,
  ]
    .filter(Boolean)
    .join("\n");
}
