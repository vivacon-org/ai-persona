import { Stage } from "@/features/studio/stage";

export const NEXT_ACTION: Record<Stage, string> = {
  [Stage.PROMPT]: "Write prompt", [Stage.IMAGES]: "Drop Flow images", [Stage.REVIEW]: "Review", [Stage.READY]: "Post", [Stage.POSTED]: "Open",
};

export function Steps({ stage, current, onStep, short }: { stage: Stage; current?: Step; onStep?: (s: Step) => void; short?: boolean }) {
  const done = (s: Step) => (s === 1 ? stage !== Stage.PROMPT : s === 2 ? stage === Stage.READY || stage === Stage.POSTED : stage === Stage.POSTED);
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
export const stepOf = (s: Stage): Step => (s === Stage.PROMPT ? 1 : s === Stage.IMAGES || s === Stage.REVIEW ? 2 : 3);
