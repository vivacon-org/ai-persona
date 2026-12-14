import { I18N_KEYS, tr } from "@/shared/i18n";
import { MediaThumbnail } from "@/shared/components";
import { postPreviews } from "@/shared/utils";
import { ResultStatus } from "@/shared/enums";
import type { CandidateView } from "../types";
import { Stage } from "../utils/stage";
import { NEXT_ACTION } from "./steps";
import { Steps } from "./steps";

export function StudioTile({
  c: candidate,
  stage,
  onOpen,
  onDiscard,
}: {
  c: CandidateView;
  stage: Stage;
  onOpen: () => void;
  onDiscard: () => void;
}) {
  const pendingCount: number = candidate.results.filter((result) => result.status === ResultStatus.PENDING).length;
  const approvedCount: number = candidate.results.filter((result) => result.status === ResultStatus.GOOD).length;
  return (
    <article className="card studio-tile">
      <MediaThumbnail
        className="tile-img"
        items={postPreviews(candidate.media, candidate.post?.permalink)}
        index={candidate.mediaIndex}
      />
      <div className="card-body">
        <Steps stage={stage} short />
        <div className="small muted">
          {candidate.post?.username ? "@" + candidate.post.username : tr(I18N_KEYS.POST_IDEA)}
          {candidate.media.length > 1 ? " " + tr(I18N_KEYS.VALUE1_IMAGES, { value1: candidate.media.length }) : ""}
          {candidate.results.length
            ? " " + tr(I18N_KEYS.VALUE1_FLOW_VALUE2_GOOD, { value1: candidate.results.length, value2: approvedCount })
            : ""}
        </div>
        <div className="row">
          <button className={stage === Stage.POSTED ? "" : "primary"} onClick={onOpen}>
            {tr(NEXT_ACTION[stage])}
            {stage === Stage.REVIEW && pendingCount ? ` ${pendingCount}` : ""}
          </button>
          <div className="grow" />
          <button
            type="button"
            className="danger quiet"
            disabled={stage === "posted"}
            title={stage === "posted" ? tr(I18N_KEYS.POST_DISCARD_POST_POSTS) : tr(I18N_KEYS.DISCARD_RETURN_TRENDS)}
            onClick={onDiscard}
          >
            {tr(I18N_KEYS.DISCARD)}
          </button>
        </div>
      </div>
    </article>
  );
}
