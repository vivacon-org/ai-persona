import { CandidateStatus } from "@/shared/lib/candidate-status";
import { ResultStatus } from "@/shared/lib/result-status";
import type { CandidateView, Publication } from "@/shared/api/api";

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

/** Post ideas by stage. One rule for the Studio filters, the menu badge and Today. */
export function stagesOf(cands: CandidateView[], pubs: Publication[]) {
  const inPost = new Set(pubs.flatMap((p) => p.resultIds));
  const counts: Record<Stage, number> = { [Stage.PROMPT]: 0, [Stage.IMAGES]: 0, [Stage.REVIEW]: 0, [Stage.READY]: 0, [Stage.POSTED]: 0 };
  for (const c of cands) if (c.status !== CandidateStatus.DISCARDED) counts[stageOf(c, inPost)]++;
  return counts;
}
