import classes from "@/features/autopilot/styles/classes";
import type { AutopilotRun } from "@/features/autopilot/types";
import { slotLabel } from "@/features/autopilot/utils/slot-label";
import { STEP_LABELS } from "@/features/autopilot/utils/step-labels";
import { postKind } from "@/features/autopilot/utils/post-kind";
import { Badge, Button, Spinner } from "@/shared/components";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { Status } from "@/shared/types";
import type { JSX } from "react";
import { PostPictures } from "./post-pictures";
import { PostText } from "./post-text";

export type RunAction = "approve" | "edit" | "redo" | "reject";

/** One post Autopilot makes or made: what it looks like, what the check found, and what the user can do with it. */
export function RunCard({
  run,
  timeZone,
  status,
  busy,
  onAction,
}: {
  run: AutopilotRun;
  timeZone: string;
  status: Status | null;
  busy: boolean;
  onAction: (action: RunAction) => void;
}): JSX.Element {
  const { publication, slides } = run;
  const review: boolean = run.status === "review";
  const label: string = postKind(slides.length, (slides[0]?.media ?? run.media) === "video");
  const problems: string[] = [
    ...slides.flatMap((slide, place) =>
      slide.problems.map((problem) =>
        slides.length > 1
          ? tr(I18N_KEYS.SLIDE_PROBLEM, { value1: place + 1, value2: translateExternalText(problem) })
          : translateExternalText(problem),
      ),
    ),
    ...run.problems.map((problem) => translateExternalText(problem)),
  ];
  return (
    <article className={classes.run} id={"run-" + run.id}>
      <PostPictures results={run.results} label={label} empty={run.working ? <Spinner /> : label} />
      <div className={classes.runText}>
        <h3>
          {slotLabel(run.slotAt, timeZone)}
          <Badge>{label}</Badge>
          {run.status === "approved" && <Badge tone="scheduled">{tr(I18N_KEYS.APPROVED)}</Badge>}
          {run.status === "failed" && <Badge tone="failed">{tr(I18N_KEYS.STOPPED)}</Badge>}
          {run.score !== null && <Badge>{tr(I18N_KEYS.QUALITY_VALUE1, { value1: run.score })}</Badge>}
        </h3>
        {run.status === "preparing" && (
          <p className={classes.muted} role="status">
            {tr(run.working ? STEP_LABELS[run.step] : I18N_KEYS.AUTOPILOT_NEXT_TRY)}
          </p>
        )}
        {run.error && (
          <p className={run.status === "failed" ? classes.errorText : classes.warnText}>
            {translateExternalText(run.error)}
          </p>
        )}
        {run.status !== "approved" && problems.length > 0 && (
          <>
            <p className={classes.small}>{tr(I18N_KEYS.CHECK_FOUND)}</p>
            <ul className={classes.runProblems}>
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </>
        )}
        {review && (run.watermark === "removed" || run.watermark === "failed") && (
          <p className={run.watermark === "failed" ? classes.warnText : classes.small}>
            {tr(run.watermark === "failed" ? I18N_KEYS.WATERMARK_STEP_FAILED : I18N_KEYS.WATERMARK_STEP_REMOVED)}
          </p>
        )}
        {publication && <PostText publication={publication} status={status} />}
        <div className={classes.row}>
          {review && (
            <Button
              variant="primary"
              disabled={busy || !publication?.platforms.length}
              onClick={() => onAction("approve")}
            >
              {tr(I18N_KEYS.APPROVE)}
            </Button>
          )}
          {publication && (
            <Button disabled={busy} onClick={() => onAction("edit")}>
              {tr(review ? I18N_KEYS.EDIT : I18N_KEYS.OPEN)}
            </Button>
          )}
          {(review || run.status === "failed") && (
            <>
              <Button disabled={busy} onClick={() => onAction("redo")}>
                {tr(I18N_KEYS.MAKE_ANOTHER_ONE)}
              </Button>
              <Button variant="danger-quiet" disabled={busy} onClick={() => onAction("reject")}>
                {tr(I18N_KEYS.REJECT)}
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
