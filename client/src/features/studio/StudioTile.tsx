import { MediaThumbnail, postPreviews } from "@/shared/components/media-popup";
import { ResultStatus } from "@/shared/lib/result-status";
import type { CandidateView } from "./api";
import { Stage } from "@/features/studio/stage";
import { NEXT_ACTION } from "./Steps";
import { Steps } from "./Steps";

export function StudioTile({ c: candidate, stage, onOpen, onDiscard }: {
  c: CandidateView; stage: Stage; onOpen: () => void; onDiscard: () => void;
}) {
  const pendingCount = candidate.results.filter((result) => result.status === ResultStatus.PENDING).length;
  const approvedCount = candidate.results.filter((result) => result.status === ResultStatus.GOOD).length;
  return (
    <article className="card studio-tile">
      <MediaThumbnail className="tile-img" items={postPreviews(candidate.media, candidate.post?.permalink)} index={candidate.mediaIndex} />
      <div className="card-body">
        <Steps stage={stage} short />
        <div className="small muted">
          {candidate.post?.username ? "@" + candidate.post.username : "Post idea"}
          {candidate.media.length > 1 ? ` · ${candidate.media.length} images` : ""}
          {candidate.results.length ? ` · ${candidate.results.length} Flow (${approvedCount} good)` : ""}
        </div>
        <div className="row">
          <button className={stage === Stage.POSTED ? "" : "primary"} onClick={onOpen}>
            {NEXT_ACTION[stage]}{stage === Stage.REVIEW && pendingCount ? ` ${pendingCount}` : ""}
          </button>
          <div className="grow" />
          <button type="button" className="danger quiet" disabled={stage === "posted"}
            title={stage === "posted" ? "In a post — discard the post in Posts first" : "Discard and return to Trends"}
            onClick={onDiscard}>Discard</button>
        </div>
      </div>
    </article>
  );
}
