import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";

/** Flow makes clips of 3 to 10 seconds without a paid plan; a longer video is made in parts. */
export const PART_SECONDS = { min: 3, max: 10 } as const;
export const MAX_PARTS = 12;
/** A clip may be asked to be this much shorter than its shots, rather than making one more clip. */
const TOLERANCE = 0.5;

type Plan = { cost: number; from: number };

/**
 * Groups the shots of a whole video (timed from its start) into as few clips as possible, of similar length, split at a
 * cut where there is one. Done here and not by the AI, which made four clips of an 11-second video.
 */
export function toParts(shots: readonly VideoShot[]): BriefPart[] {
  const steps: VideoShot[] = shots.flatMap(withinOneClip);
  // best[i]: the cheapest way to put the first i shots into clips; its last clip starts at shot `from`.
  const best: Plan[] = [{ cost: 0, from: 0 }];
  for (let end: number = 1; end <= steps.length; end++) {
    let plan: Plan = { cost: Infinity, from: end - 1 };
    for (let from: number = end - 1; from >= 0; from--) {
      const length: number = steps[end - 1]!.end - steps[from]!.start;
      if (length > PART_SECONDS.max + TOLERANCE && from < end - 1) break;
      const cost: number =
        best[from]!.cost +
        10_000 + // one more clip
        length ** 2 + // similar lengths
        (length < PART_SECONDS.min ? 500 : 0) +
        (from > 0 && !steps[from]!.cut ? 20 : 0);
      if (cost < plan.cost) plan = { cost, from };
    }
    best.push(plan);
  }
  const parts: BriefPart[] = [];
  for (let end: number = steps.length; end > 0; end = best[end]!.from)
    parts.unshift(toPart(steps.slice(best[end]!.from, end)));
  return parts.slice(0, MAX_PARTS);
}

function toPart(shots: VideoShot[]): BriefPart {
  const offset: number = shots[0]!.start;
  const length: number = shots.at(-1)!.end - offset;
  const texts: string[] = [...new Set(shots.flatMap((shot) => shot.onScreenText ?? []))];
  return {
    seconds: Math.min(PART_SECONDS.max, Math.max(PART_SECONDS.min, Math.round(length))),
    shots: shots.map((shot) => ({ ...shot, start: tenth(shot.start - offset), end: tenth(shot.end - offset) })),
    ...(texts.length ? { onScreenText: texts.join("; ") } : {}),
  };
}

/** A single shot longer than a clip becomes equal pieces of one take. */
function withinOneClip(shot: VideoShot): VideoShot[] {
  const length: number = shot.end - shot.start;
  const pieces: number = Math.ceil((length - TOLERANCE) / PART_SECONDS.max);
  if (pieces <= 1) return [shot];
  return Array.from({ length: pieces }, (_, index) => ({
    ...shot,
    start: shot.start + (length * index) / pieces,
    end: shot.start + (length * (index + 1)) / pieces,
    cut: index === 0 && shot.cut,
    action: `${shot.action} (stretch ${index + 1} of ${pieces} of this movement)`,
  }));
}

const tenth = (seconds: number): number => Math.round(seconds * 10) / 10;
