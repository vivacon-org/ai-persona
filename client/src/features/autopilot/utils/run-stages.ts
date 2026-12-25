import type { AutopilotRun } from "@/features/autopilot/types";
import { I18N_KEYS, type TranslationKey } from "@/shared/i18n";

export type RunStage = { label: TranslationKey; state: "done" | "now" | "next" };

/** What the user sees of a post on its way: the parts of the app it goes through, and where it is. */
export function runStages(
  {
    media,
    status,
    step,
    slides,
    slide,
    videoId,
  }: Pick<AutopilotRun, "media" | "status" | "step" | "slides" | "slide" | "videoId">,
  watermarkTool: boolean,
): RunStage[] {
  /** Of the slide that is worked on; the stages themselves are those of the whole post. */
  const video: boolean = (slides[slide]?.media ?? media) === "video";
  const clips: boolean = video || slides.some((one) => one.media === "video");
  const labels: TranslationKey[] = [
    I18N_KEYS.TRENDS,
    I18N_KEYS.STAGE_IDEA,
    I18N_KEYS.STAGE_PICTURE,
    ...(clips ? [I18N_KEYS.VIDEO] : []),
    ...(watermarkTool ? [I18N_KEYS.WATERMARK] : []),
    I18N_KEYS.STAGE_CHECK,
    I18N_KEYS.CAPTION,
    I18N_KEYS.STAGE_READY,
  ];
  // The first frame of a clip is cleaned and checked too: to the user that is still making the picture.
  const firstFrame: boolean = video && videoId === null;
  const at: Record<AutopilotRun["step"], TranslationKey> = {
    trends: I18N_KEYS.TRENDS,
    idea: I18N_KEYS.STAGE_IDEA,
    image: I18N_KEYS.STAGE_PICTURE,
    watermark: firstFrame ? I18N_KEYS.STAGE_PICTURE : watermarkTool ? I18N_KEYS.WATERMARK : I18N_KEYS.STAGE_CHECK,
    check: video ? I18N_KEYS.STAGE_PICTURE : I18N_KEYS.STAGE_CHECK,
    video: I18N_KEYS.VIDEO,
    video_check: I18N_KEYS.STAGE_CHECK,
    post: I18N_KEYS.CAPTION,
  };
  const ready: boolean = status === "review" || status === "approved";
  const now: number = ready ? labels.length : labels.indexOf(at[step]);
  return labels.map((label, index) => ({ label, state: index < now ? "done" : index === now ? "now" : "next" }));
}
