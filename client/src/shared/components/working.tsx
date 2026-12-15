import { I18N_KEYS, tr } from "@/shared/i18n";
import { useElapsed } from "@/shared/hooks";
import { Spinner } from "./spinner";

export function Working({ steps, hint }: { steps: [string, number][]; hint?: string }) {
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
    <div className="working">
      <ol>
        {steps.map(([label], index) => (
          <li key={label} className={index < current ? "done" : index === current ? "now" : ""}>
            {index < current ? "✓" : index === current ? <Spinner /> : "○"} {label}
          </li>
        ))}
      </ol>
      <div className="small muted">
        {tr(I18N_KEYS.VALUE1_S, { value1: elapsedSeconds.toFixed(0) })}
        {hint ? " · " + hint : ""}
      </div>
    </div>
  );
}
