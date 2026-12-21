import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { useElapsed } from "@/shared/hooks";
import { Spinner } from "./spinner";
import type { JSX } from "react";

export function Working({ steps, hint }: { steps: [string, number][]; hint?: string }): JSX.Element {
  const elapsedSeconds: number = useElapsed();
  let cumulativeSeconds: number = 0;
  let current: number = steps.length - 1;
  for (let i: number = 0; i < steps.length; i++) {
    cumulativeSeconds += steps[i]![1];
    if (elapsedSeconds < cumulativeSeconds) {
      current = i;
      break;
    }
  }
  return (
    <div className={classes.working}>
      <ol>
        {steps.map(([label], index) => (
          <li key={label} className={index < current ? classes.done : index === current ? classes.now : ""}>
            {index < current ? "✓" : index === current ? <Spinner /> : "○"} {label}
          </li>
        ))}
      </ol>
      <div className={joinClasses(classes.small, classes.muted)}>
        {tr(I18N_KEYS.VALUE1_S, { value1: elapsedSeconds.toFixed(0) })}
        {hint ? " · " + hint : ""}
      </div>
    </div>
  );
}
