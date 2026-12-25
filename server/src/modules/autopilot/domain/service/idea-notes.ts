import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import type { Brief } from "@/modules/studio";

const ORIGINAL: string =
  "The reference is only a spark. Make something new that belongs to the persona's own life: another place, outfit and moment than in the reference.";
const VIDEO: string =
  "The video is one continuous take of 6 to 10 seconds without any cut, that one person with a phone can film. " +
  "Something small really happens in it, with a hook in the first second and a payoff at the end.";
/** A carousel has one shape for all, so a tall clip next to a picture is cut. */
const CROP: string = "Keep her and everything important near the middle: the top and the bottom may be cut off";

/** What the AI that writes the idea of one slide has to know. earlier: the ideas of the slides before it. */
export function ideaNote(
  { media }: RunSlide,
  { place, count, earlier }: { place: number; count: number; earlier: readonly Brief[] },
  wishes: readonly string[],
): string {
  return [ORIGINAL, media === "video" ? VIDEO : "", count > 1 ? carouselNote(place, count, earlier) : "", ...wishes]
    .filter(Boolean)
    .join("\n");
}

/** What a picture needs besides its idea. problems: what the check found in the try before. */
export function pictureNote({ media }: RunSlide, count: number, note: string, problems: readonly string[]): string {
  return [
    note,
    problems.length ? `Get this right, it went wrong before: ${problems.join("; ")}` : "",
    media === "video" && count > 1 ? CROP : "",
  ]
    .filter(Boolean)
    .join(". ");
}

/** All slides are of one moment in her life. */
function carouselNote(place: number, count: number, earlier: readonly Brief[]): string {
  const [first] = earlier;
  if (!first)
    return (
      `This is the first of ${count} pictures and clips of one carousel post: it must make people want to swipe. ` +
      "Write the caption and the hashtags for the whole carousel."
    );
  return [
    `This is number ${place + 1} of ${count} of one carousel post, all taken at the same place on the same day.`,
    `Keep exactly this outfit: ${first.outfit}`,
    `Keep exactly this place: ${first.setting}`,
    `Keep exactly this light: ${first.lighting}`,
    "Take from the reference only what kind of picture comes here, for example a close-up, a detail, from behind or another corner.",
    "These are in the carousel already, so choose a clearly different pose, moment and framing:",
    ...earlier.map(
      ({ pose, moment, camera }) => `- ${[pose, moment, camera].filter(Boolean).join("; ").slice(0, 300)}`,
    ),
  ].join("\n");
}
