import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { Button, Card } from "@/shared/components";
import { StudioMediaStack } from "./studio-media-stack";
import { postPreviews, resultPreview } from "@/shared/utils";
import { ResultStatus } from "@/shared/enums";
import type { CandidateView } from "@/features/studio/types";
import { Stage } from "@/features/studio/utils/stage";
import { NEXT_ACTION } from "./steps";
import { StepBar } from "./steps";
import type { JSX } from "react";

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
}): JSX.Element {
  const pendingCount: number = candidate.results.filter((result) => result.status === ResultStatus.PENDING).length;
  const approvedCount: number = candidate.results.filter((result) => result.status === ResultStatus.GOOD).length;
  return (
    <Card className={joinClasses(classes.studioTile, classes.tallCard)} onClick={onOpen}>
      <StudioMediaStack
        following={postPreviews(candidate.media)}
        followingIndex={candidate.mediaIndex}
        current={candidate.results.map((result) => resultPreview(result.file))}
      />
      <div className={classes.cardBody}>
        <div className={classes.cardInfo}>
          <StepBar stage={stage} />
          <div className={joinClasses(classes.small, classes.muted)}>
            {candidate.post?.username ? "@" + candidate.post.username : tr(I18N_KEYS.POST_IDEA)}
            {candidate.media.length > 1 ? " " + tr(I18N_KEYS.VALUE1_IMAGES, { value1: candidate.media.length }) : ""}
            {candidate.results.length
              ? " " + tr(I18N_KEYS.VALUE1_FLOW_VALUE2_GOOD, { value1: candidate.results.length, value2: approvedCount })
              : ""}
          </div>
        </div>
        <div className={classes.row}>
          <Button className={classes.grow} variant={stage === Stage.POSTED ? "default" : "primary"}>
            {tr(NEXT_ACTION[stage])}
            {stage === Stage.REVIEW && pendingCount ? ` ${pendingCount}` : ""}
          </Button>
          <Button
            type="button"
            variant="danger-quiet"
            disabled={stage === "posted"}
            title={stage === "posted" ? tr(I18N_KEYS.POST_DISCARD_POST_POSTS) : tr(I18N_KEYS.DISCARD_RETURN_TRENDS)}
            onClick={(event) => {
              event.stopPropagation();
              onDiscard();
            }}
          >
            {tr(I18N_KEYS.DISCARD)}
          </Button>
        </div>
      </div>
    </Card>
  );
}
