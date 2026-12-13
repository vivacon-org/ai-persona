import { Stage } from "@/features/studio/stage";

export const NEXT_ACTION: Record<Stage, string> = {
  [Stage.PROMPT]: "Write prompt", [Stage.IMAGES]: "Drop Flow images", [Stage.REVIEW]: "Review", [Stage.READY]: "Post", [Stage.POSTED]: "Open",
};

export function Steps({ stage, current, onStep, short }: { stage: Stage; current?: Step; onStep?: (step: Step) => void; short?: boolean }) {
  const isStepDone = (stepNumber: Step) => (stepNumber === 1 ? stage !== Stage.PROMPT : stepNumber === 2 ? stage === Stage.READY || stage === Stage.POSTED : stage === Stage.POSTED);
  const labels: [Step, string][] = [[1, "Prompt"], [2, short ? "Images" : "Flow images"], [3, "Post"]];
  return (
    <ol className="steps" role={onStep ? "tablist" : undefined}>
      {labels.map(([stepNumber, label]) => {
        const className = (isStepDone(stepNumber) ? "done" : stepOf(stage) === stepNumber ? "now" : "") + (current === stepNumber ? " current" : "");
        const content = <>{isStepDone(stepNumber) ? "✓" : stepNumber} {label}</>;
        return (
          <li key={stepNumber} className={className}>
            {onStep ? <button type="button" role="tab" aria-selected={current === stepNumber} onClick={() => onStep(stepNumber)}>{content}</button> : content}
          </li>
        );
      })}
    </ol>
  );
}

export type Step = 1 | 2 | 3;
export const stepOf = (stage: Stage): Step => (stage === Stage.PROMPT ? 1 : stage === Stage.IMAGES || stage === Stage.REVIEW ? 2 : 3);
