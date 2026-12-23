import type { JSX, ReactNode } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import classes from "@/shared/styles/classes";
import { ProgressBar } from "./progress-bar";

/** The loading bar of a RefreshButton. It slides, and fills up instead once some of a known total is done. */
export function RefreshBar({
  refreshing,
  done = 0,
  total = 0,
  children,
}: {
  refreshing: boolean;
  done?: number;
  total?: number;
  /** A line of details under the bar. */
  children?: ReactNode;
}): JSX.Element | null {
  if (!refreshing) return null;
  const counted: boolean = done > 0 && total > 0;
  return (
    <div className={classes.progress}>
      <ProgressBar
        label={tr(I18N_KEYS.REFRESHING)}
        value={counted ? done : null}
        max={total}
        indeterminatePercent={35}
        {...(counted ? {} : { fillClassName: classes.barSliding })}
      />
      {children}
    </div>
  );
}
