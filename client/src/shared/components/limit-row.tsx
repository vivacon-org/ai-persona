import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { LimitItem } from "@/shared/types";
import { ProgressBar } from "./progress-bar";
import type { JSX } from "react";

export function LimitRow({ item, detailed }: { item: LimitItem; detailed?: boolean }): JSX.Element {
  const dot: string = item.level === "bad" ? classes.off : item.enabled === false ? "" : classes.on;
  return (
    <div className={joinClasses(classes.limitRow, classes[item.level])}>
      <div className={joinClasses(classes.row, classes.small)}>
        <i className={joinClasses(classes.dot, dot)} />
        <b>{item.name}</b>
        <span className={joinClasses(classes.muted, classes.statusLabel)}>{item.state}</span>
        <span className={classes.grow} />
        {item.max !== undefined && (
          <span>
            {item.used}
            {item.unit ?? ""} / {item.max}
            {item.unit ?? ""}
          </span>
        )}
      </div>
      {item.max !== undefined && (
        <div className={joinClasses(classes.meter, item.level !== "ok" && classes[item.level])}>
          <ProgressBar label={item.name} value={item.used ?? null} max={item.max} />
        </div>
      )}
      {detailed && item.note && <div className={joinClasses(classes.small, classes.muted)}>{item.note}</div>}
    </div>
  );
}
