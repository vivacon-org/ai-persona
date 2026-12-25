import { type AutopilotReviewService, RunStatus } from "@/modules/autopilot";
import type { InboxService } from "@/modules/inbox";
import type { PostsService } from "@/modules/publishing";
import type { CandidatesService } from "@/modules/studio";

export type PipelineCounts = {
  needPrompt: number;
  needImages: number;
  toReview: number;
  ready: number;
  failed: number;
  scheduled: number;
  /** Comments waiting for an answer. */
  inbox: number;
  /** Finished posts that wait for a yes. What Autopilot still works on is counted nowhere. */
  toApprove: number;
};

/** Cross-module pipeline counts for the sidebar and setup screen (joins Studio + Publishing). */
export async function computeCounts(container: {
  candidatesService: CandidatesService;
  postsService: PostsService;
  inboxService: InboxService;
  autopilotReviewService: AutopilotReviewService;
}): Promise<PipelineCounts> {
  const [allCandidates, results, publications, inbox, runs] = await Promise.all([
    container.candidatesService.list(),
    container.candidatesService.listResults(),
    container.postsService.list(),
    container.inboxService.openCount(),
    container.autopilotReviewService.unapproved(),
  ]);
  const own: Set<string | null> = new Set(runs.map((run) => run.candidateId));
  const candidates = allCandidates.filter((candidate) => !own.has(candidate.id));
  const hasResults: Set<string> = new Set(
    results.map((result) => result.candidateId).filter((id): id is string => Boolean(id)),
  );
  const hasGood: Set<string> = new Set(
    results
      .filter((result) => result.status === "good")
      .map((result) => result.candidateId)
      .filter((id): id is string => Boolean(id)),
  );
  const used: Set<string> = new Set(
    publications
      .filter((publication) => publication.status !== "draft" && publication.status !== "failed")
      .flatMap((publication) => publication.resultIds),
  );
  const inDraft: Set<string> = new Set(
    publications
      .filter((publication) => publication.status === "draft" || publication.status === "failed")
      .flatMap((publication) => publication.resultIds),
  );
  const inPost: Set<string> = new Set([...used, ...inDraft]);
  let needPrompt: number = 0,
    needImages: number = 0,
    toReview: number = 0;
  for (const candidate of candidates) {
    if (candidate.results.some((result) => inPost.has(result.id))) continue;
    if (!candidate.ideas.some(Boolean)) needPrompt++;
    else if (!hasResults.has(candidate.id)) needImages++;
    else if (!hasGood.has(candidate.id)) toReview++;
  }
  return {
    needPrompt,
    needImages,
    toReview,
    ready: results.filter((result) => result.status === "good" && !inPost.has(result.id)).length,
    failed: publications.filter((publication) => publication.status === "failed").length,
    scheduled: publications.filter((publication) => publication.status === "scheduled").length,
    inbox,
    toApprove: publications.filter(
      ({ id, status }) =>
        status === "draft" && !runs.some((run) => run.status === RunStatus.PREPARING && run.publicationId === id),
    ).length,
  };
}
