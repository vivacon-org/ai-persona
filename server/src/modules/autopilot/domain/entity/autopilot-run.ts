import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import type { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import type { RunWatermark } from "@/modules/autopilot/domain/valueobject/run-watermark";
import type { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";

/** One post Autopilot makes by itself, from the idea to the finished draft. */
export type AutopilotRun = {
  id: string;
  /** When the post is meant to go out. */
  slotAt: number;
  media: RunMedia;
  status: RunStatus;
  /** What is done next while it is being prepared. */
  step: RunStep;
  candidateId: string | null;
  /** The pictures and clips of the post, in order: several for a carousel. Empty until there is an idea. */
  slides: RunSlide[];
  /** The place in slides that is worked on. The fields down to videoId, tries, score and problems are about that one. */
  slide: number;
  /** The best picture so far. For a video: its first frame. */
  imageId: string | null;
  /** The newest picture, until it is checked. */
  draftId: string | null;
  videoId: string | null;
  publicationId: string | null;
  /** Pictures made. */
  tries: number;
  failures: number;
  /** Started by the user with "Make a post now": made while Autopilot is off too, and never posted without a yes. */
  manual: boolean;
  /** What the watermark step did with the newest picture or clip; null when it did not run. */
  watermark: RunWatermark | null;
  /** 0 to 100, from the quality check of what is shown; null before the first check. */
  score: number | null;
  problems: string[];
  /** What the user asked for when they wanted another one. */
  note: string;
  error: string | null;
  /** Above 0 while a step runs. */
  leaseUntil: number;
  createdAt: number;
  updatedAt: number;
};
