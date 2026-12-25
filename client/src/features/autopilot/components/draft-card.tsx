import classes from "@/features/autopilot/styles/classes";
import type { QueuedPost } from "@/features/autopilot/types";
import { postKind } from "@/features/autopilot/utils/post-kind";
import { Badge, Button } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { Status } from "@/shared/types";
import { isVideoFile } from "@/shared/utils";
import type { JSX } from "react";
import { PostPictures } from "./post-pictures";
import { PostText } from "./post-text";

export type DraftAction = "approve" | "edit" | "discard";

/** One of the user's own posts that waits for a yes. */
export function DraftCard({
  post: { publication, results },
  status,
  busy,
  onAction,
}: {
  post: QueuedPost;
  status: Status | null;
  busy: boolean;
  onAction: (action: DraftAction) => void;
}): JSX.Element {
  const [first] = results;
  const label: string = postKind(results.length, first !== undefined && isVideoFile(first.file));
  return (
    <article className={classes.run}>
      <PostPictures results={results} label={label} empty={tr(I18N_KEYS.NO_PREVIEW)} />
      <div className={classes.runText}>
        <h3>
          <Badge>{label}</Badge>
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.GETS_NEXT_FREE_DAY)}</span>
        </h3>
        <PostText publication={publication} status={status} />
        <div className={classes.row}>
          <Button
            variant="primary"
            disabled={busy || !publication.platforms.length}
            onClick={() => onAction("approve")}
          >
            {tr(I18N_KEYS.APPROVE)}
          </Button>
          <Button disabled={busy} onClick={() => onAction("edit")}>
            {tr(I18N_KEYS.EDIT)}
          </Button>
          <Button variant="danger-quiet" disabled={busy} onClick={() => onAction("discard")}>
            {tr(I18N_KEYS.DISCARD)}
          </Button>
        </div>
      </div>
    </article>
  );
}
