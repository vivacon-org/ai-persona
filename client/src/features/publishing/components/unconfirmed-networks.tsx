import type { JSX } from "react";
import classes from "@/features/publishing/styles/classes";
import type { Platform, Publication } from "@/features/publishing/types";
import { Button } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";

/** A network took the post but its answer got lost: only the user can see whether it is online, and it must not go out twice. */
export function UnconfirmedNetworks({
  publication,
  nameOf,
  busy,
  onAnswer,
}: {
  publication: Publication;
  nameOf: (platform: Platform) => string;
  busy: boolean;
  onAnswer: (platform: Platform, online: boolean) => void;
}): JSX.Element {
  return (
    <>
      {publication.results
        .filter((result) => result.unconfirmed)
        .map(({ platform }) => (
          <div key={platform}>
            <p>{tr(I18N_KEYS.POST_MAY_BE_ONLINE, { value1: nameOf(platform) })}</p>
            <div className={classes.row}>
              <Button disabled={busy} onClick={() => onAnswer(platform, true)}>
                {tr(I18N_KEYS.IT_IS_ONLINE)}
              </Button>
              <Button disabled={busy} onClick={() => onAnswer(platform, false)}>
                {tr(I18N_KEYS.IT_IS_NOT_ONLINE)}
              </Button>
            </div>
          </div>
        ))}
    </>
  );
}
