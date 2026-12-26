import classes from "@/shared/styles/classes";
import type { JSX, ReactNode } from "react";
import { Button } from "./button";

/** Removable pill tag (e.g. selected account filters in Trends or hashtags in Posts). */
export function Chip({
  children,
  onRemove,
  removeLabel,
  role,
}: {
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  role?: string;
}): JSX.Element {
  return (
    <span className={classes.chip} role={role}>
      {children}
      {onRemove && (
        <Button type="button" className={classes.chipX} aria-label={removeLabel} onClick={onRemove}>
          ✕
        </Button>
      )}
    </span>
  );
}
