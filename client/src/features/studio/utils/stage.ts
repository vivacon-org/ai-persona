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
  if (candidate.results.some((result) => result.status === ResultStatus.PENDING)) return Stage.REVIEW;
  const approvedResults: FlowResult[] = candidate.results.filter((result) => result.status === ResultStatus.GOOD);
  if (approvedResults.length && approvedResults.every((result) => inPost.has(result.id))) return Stage.POSTED;
  if (approvedResults.length) return Stage.READY;
  if (candidate.hasDiscardedResults) return Stage.REVIEW;
  return candidate.ideas.some(Boolean) ? Stage.IMAGES : Stage.PROMPT;
}
