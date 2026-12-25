import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { type Publication, PublicationStatus } from "@/modules/publishing";

/** The user may have deleted, scheduled or unscheduled the post in Posts: the run follows it. */
export function statusAfter(run: AutopilotRun, posts: readonly Publication[]): RunStatus {
  if (!run.publicationId || (run.status !== RunStatus.REVIEW && run.status !== RunStatus.APPROVED)) return run.status;
  const post: Publication | undefined = posts.find((one) => one.id === run.publicationId);
  if (!post) return RunStatus.REJECTED;
  return post.status === PublicationStatus.DRAFT ? RunStatus.REVIEW : RunStatus.APPROVED;
}
