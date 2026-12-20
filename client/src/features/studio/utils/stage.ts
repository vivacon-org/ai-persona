import { ResultStatus } from "@/shared/enums";
import type { CandidateView, FlowResult } from "@/features/studio/types";

/** Where a candidate is in the workflow. */
export enum Stage {
  PROMPT = "prompt",
  IMAGES = "images",
  REVIEW = "review",
  READY = "ready",
  POSTED = "posted",
}

export function stageOf(candidate: CandidateView, inPost: Set<string>): Stage {
  if (!candidate.ideas.some(Boolean)) return Stage.PROMPT;
  if (candidate.results.some((result) => result.status === ResultStatus.PENDING)) return Stage.REVIEW;
  const approvedResults: FlowResult[] = candidate.results.filter((result) => result.status === ResultStatus.GOOD);
  if (approvedResults.length && approvedResults.every((result) => inPost.has(result.id))) return Stage.POSTED;
  if (approvedResults.length) return Stage.READY;
  return Stage.IMAGES;
}
