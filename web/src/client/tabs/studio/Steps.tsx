import { type Stage } from "../../stage";

export const NEXT_ACTION: Record<Stage, string> = {
  prompt: "Write prompt", images: "Drop Flow images", review: "Review", ready: "Post", posted: "Open",
};

export function Steps({ stage, current, onStep, short }: { stage: Stage; current?: Step; onStep?: (s: Step) => void; short?: boolean }) {
  const done = (s: Step) => (s === 1 ? stage !== "prompt" : s === 2 ? stage === "ready" || stage === "posted" : stage === "posted");
  const labels: [Step, string][] = [[1, "Prompt"], [2, short ? "Images" : "Flow images"], [3, "Post"]];
  return (
    <ol className="steps" role={onStep ? "tablist" : undefined}>
      {labels.map(([s, label]) => {
        const cls = (done(s) ? "done" : stepOf(stage) === s ? "now" : "") + (current === s ? " current" : "");
        const text = <>{done(s) ? "✓" : s} {label}</>;
        return (
          <li key={s} className={cls}>
            {onStep ? <button type="button" role="tab" aria-selected={current === s} onClick={() => onStep(s)}>{text}</button> : text}
          </li>
        );
      })}
    </ol>
  );
}

export type Step = 1 | 2 | 3;
export const stepOf = (s: Stage): Step => (s === "prompt" ? 1 : s === "images" || s === "review" ? 2 : 3);
