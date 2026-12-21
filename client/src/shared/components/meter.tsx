import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { ProgressBar } from "./progress-bar";
import type { JSX } from "react";

export function Meter({
  label,
  used,
  max,
  unit = "",
  onClick,
}: {
  label: string;
  used: number;
  max: number;
  unit?: string;
  onClick?: () => void;
}): JSX.Element {
  const percent: number = Math.min(100, (used / max) * 100);
  const level: string = percent >= 90 ? classes.bad : percent >= 75 ? classes.warn : "";
  return (
    <div className={joinClasses(classes.meter, level)} onClick={onClick} role={onClick ? "button" : undefined}>
      <div className={joinClasses(classes.row, classes.small)}>
        <span className={classes.grow}>{label}</span>
        <span>
          {used}
          {unit} / {max}
          {unit}
        </span>
      </div>
      <ProgressBar label={label} value={used} max={max} />
    </div>
  );
}
