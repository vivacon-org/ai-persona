import classes from "@/shared/styles/classes";
import type { JSX, ReactNode } from "react";

/** Attention banner shown above content (e.g. missing provider, multi-part video instructions, or publishing note). */
export function Notice({ children, action }: { children: ReactNode; action?: ReactNode }): JSX.Element {
  return (
    <div className={classes.notice} role="status">
      {children}
      {action}
    </div>
  );
}
