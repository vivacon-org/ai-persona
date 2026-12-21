import classes from "@/shared/styles/classes";
import type { JSX } from "react";
export function Spinner(): JSX.Element {
  return <span className={classes.spinner} aria-hidden="true" />;
}
