import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import { AUTOPILOT_RULES } from "@/modules/autopilot/domain/valueobject/autopilot-rules";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";
import type { RunWatermark } from "@/modules/autopilot/domain/valueobject/run-watermark";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { imageUrlOf, type MediaItem } from "@/modules/shared/domain/valueobject/media-item";

export const newSlide = (index: number, media: RunMedia): RunSlide => ({
  index,
  media,
  resultId: null,
  ownId: null,
  score: null,
  problems: [],
  watermark: null,
});

/**
 * The slides to make after a trend: a picture for a picture, a clip for a video. One whose picture the network does not
 * share gives no idea; when that is so for all of them, writing the first idea says it.
 */
export function slidesAfter(trend: readonly MediaItem[], videos: boolean): RunSlide[] {
  const slides: RunSlide[] = trend
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => imageUrlOf(item) !== null && (videos || item.type === "IMAGE"))
    .slice(0, AUTOPILOT_RULES.slides)
    .map(({ item, index }) => newSlide(index, mediaOf(item)));
  return slides.length ? slides : trend.slice(0, 1).map((item) => newSlide(0, mediaOf(item)));
}

const mediaOf = ({ type }: MediaItem): RunMedia => (type === "VIDEO" ? "video" : "photo");

/** The picture or clip that is worked on. */
export function currentSlide({ slides, slide }: AutopilotRun): RunSlide {
  const current: RunSlide | undefined = slides[slide];
  if (!current) throw new DomainError("A part of this post is missing. Make another one.");
  return current;
}

/** Starts on one slide: nothing is made of it yet. */
export function workOn(slides: RunSlide[], slide: number): Partial<AutopilotRun> {
  return {
    slides,
    slide,
    step: RunStep.IMAGE,
    imageId: null,
    draftId: null,
    videoId: null,
    tries: 0,
    failures: 0,
    score: null,
    problems: [],
    watermark: null,
  };
}

/** Goes on with the next open slide, or with the post when none is left. What the user added is waiting, so it is first. */
export function goOnWith(slides: RunSlide[]): Partial<AutopilotRun> {
  const added: number = slides.findIndex(({ resultId, ownId }) => !resultId && ownId);
  const next: number = added === -1 ? slides.findIndex(({ resultId }) => !resultId) : added;
  return next === -1 ? { ...workOn(slides, 0), ...verdictOf(slides), step: RunStep.POST } : workOn(slides, next);
}

/** The picture or clip that was worked on is done. */
export function finishSlide(
  { slides, slide, watermark }: AutopilotRun,
  resultId: string,
  verdict: Pick<RunSlide, "score" | "problems">,
): Partial<AutopilotRun> {
  return goOnWith(slides.map((one, place) => (place === slide ? { ...one, ...verdict, resultId, watermark } : one)));
}

/** After a check: the best picture so far is good enough, or it is made again, or it was the last try. */
export function afterPicture(
  run: AutopilotRun,
  { imageId, score, problems }: { imageId: string; score: number; problems: string[] },
): Partial<AutopilotRun> {
  const passed: boolean = score >= AUTOPILOT_RULES.passScore;
  if (!passed && run.tries < AUTOPILOT_RULES.pictures) return { step: RunStep.IMAGE };
  if (currentSlide(run).media === "photo") return finishSlide(run, imageId, { score, problems });
  if (passed) return { step: RunStep.VIDEO };
  // A clip costs far more than a picture, and a bad first frame never becomes a good one. The user may add their own.
  const error: string = `None of ${run.tries} pictures was good enough to become a video.`;
  return { status: RunStatus.FAILED, step: RunStep.IMAGE, error };
}

/** The user's own file takes the place of what the AI would make. They chose it, so no other one is made. */
export function takeOwn(resultId: string, video: boolean): Partial<AutopilotRun> {
  return {
    draftId: video ? null : resultId,
    videoId: video ? resultId : null,
    tries: AUTOPILOT_RULES.pictures,
    step: RunStep.WATERMARK,
  };
}

/** A post is as good as its weakest slide. What is wrong with a slide stays with the slide. */
function verdictOf(slides: readonly RunSlide[]): Pick<AutopilotRun, "score" | "watermark"> {
  const scores: number[] = slides.flatMap(({ score }) => score ?? []);
  const marks: (RunWatermark | null)[] = slides.map(({ watermark }) => watermark);
  return {
    score: scores.length ? Math.min(...scores) : null,
    watermark: (["failed", "removed", "none"] as const).find((mark) => marks.includes(mark)) ?? null,
  };
}
