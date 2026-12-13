import { ResultStatus } from "@/shared/lib/result-status";
import type { CandidateView } from "./api";

/** Where a candidate is in the workflow. */
export enum Stage {
  PROMPT = "prompt",
  IMAGES = "images",
  REVIEW = "review",
  READY = "ready",
  POSTED = "posted",
}

export function stageOf(c: CandidateView, inPost: Set<string>): Stage {
  if (!c.ideas.some(Boolean)) return Stage.PROMPT;
  if (c.results.some((r) => r.status === ResultStatus.PENDING)) return Stage.REVIEW;
  const good = c.results.filter((r) => r.status === ResultStatus.GOOD);
  if (good.length && good.every((r) => inPost.has(r.id))) return Stage.POSTED;
  if (good.length) return Stage.READY;
  return Stage.IMAGES;
}
