import type { CandidateView, Publication } from "./api";

/** Where a candidate is in the workflow. */
export type Stage = "prompt" | "images" | "review" | "ready" | "posted";
export function stageOf(c: CandidateView, inPost: Set<string>): Stage {
  if (!c.ideas.some(Boolean)) return "prompt";
  if (c.results.some((r) => r.status === "pending")) return "review";
  const good = c.results.filter((r) => r.status === "good");
  if (good.length && good.every((r) => inPost.has(r.id))) return "posted";
  if (good.length) return "ready";
  return "images";
}

/** Post ideas by stage. One rule for the Studio filters, the menu badge and Today. */
export function stagesOf(cands: CandidateView[], pubs: Publication[]) {
  const inPost = new Set(pubs.flatMap((p) => p.resultIds));
  const counts: Record<Stage, number> = { prompt: 0, images: 0, review: 0, ready: 0, posted: 0 };
  for (const c of cands) if (c.status !== "discarded") counts[stageOf(c, inPost)]++;
  return counts;
}
