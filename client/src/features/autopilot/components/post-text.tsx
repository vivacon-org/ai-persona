import classes from "@/features/autopilot/styles/classes";
import type { Publication } from "@/features/publishing";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { Status } from "@/shared/types";
import { networkName } from "@/shared/utils";
import type { JSX } from "react";

/** What a post says and where it goes. */
export function PostText({ publication, status }: { publication: Publication; status: Status | null }): JSX.Element {
  return (
    <>
      <p className={classes.runCaption}>{publication.caption || tr(I18N_KEYS.EMPTY_CAPTION)}</p>
      {publication.hashtags.length > 0 && (
        <p className={joinClasses(classes.small, classes.muted)}>
          {publication.hashtags.map((tag) => "#" + tag).join(" ")}
        </p>
      )}
      <p className={joinClasses(classes.small, classes.muted)}>
        {publication.platforms.length
          ? publication.platforms.map((id) => networkName(status, id)).join(" · ")
          : tr(I18N_KEYS.NO_NETWORK_FOR_POST)}
      </p>
    </>
  );
}
