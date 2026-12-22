import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Button } from "@/shared/components";
import { type TranslationKey, I18N_KEYS, tr } from "@/shared/i18n";
import { Stage } from "@/features/studio/utils/stage";
import type { JSX } from "react";

export const NEXT_ACTION: Record<Stage, TranslationKey> = {
  [Stage.PROMPT]: I18N_KEYS.WRITE_PROMPT,
  [Stage.IMAGES]: I18N_KEYS.DROP_FLOW_IMAGES,
  [Stage.REVIEW]: I18N_KEYS.REVIEW,
  [Stage.READY]: I18N_KEYS.POST,
  [Stage.POSTED]: I18N_KEYS.OPEN,
};

export function Steps({
  stage,
  current,
  onStep,
}: {
  stage: Stage;
  current?: Step;
  onStep?: (step: Step) => void;
}): JSX.Element {
  const isStepDone: (stepNumber: Step) => boolean = (stepNumber: Step) =>
    stepNumber === 1
      ? stage !== Stage.PROMPT
      : stepNumber === 2
        ? stage === Stage.REVIEW || stage === Stage.READY || stage === Stage.POSTED
        : stepNumber === 3
          ? stage === Stage.READY || stage === Stage.POSTED
          : stage === Stage.POSTED;
  const labels: [Step, string][] = [
    [1, tr(I18N_KEYS.PROMPT)],
    [2, tr(I18N_KEYS.GENERATE)],
    [3, tr(I18N_KEYS.FLOW_IMAGES)],
    [4, tr(I18N_KEYS.POST)],
  ];
  return (
    <ol className={classes.steps} role={onStep ? "tablist" : undefined}>
      {labels.map(([stepNumber, label]) => {
        const className: string = joinClasses(
          isStepDone(stepNumber) ? classes.done : stepOf(stage) === stepNumber ? classes.now : "",
          current === stepNumber ? classes.current : "",
        );
        const content: JSX.Element = (
          <>
            {isStepDone(stepNumber) ? "✓" : stepNumber} {label}
          </>
        );
        return (
          <li key={stepNumber} className={className}>
            {onStep ? (
              <Button
                type="button"
                role="tab"
                aria-selected={current === stepNumber}
                onClick={() => onStep(stepNumber)}
              >
                {content}
              </Button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** How far an idea is, on its card: four segments and the step it waits at. */
export function StepBar({ stage }: { stage: Stage }): JSX.Element {
  const step: Step = stepOf(stage);
  const names: Record<Step, TranslationKey> = {
    1: I18N_KEYS.PROMPT,
    2: I18N_KEYS.GENERATE,
    3: I18N_KEYS.IMAGES,
    4: I18N_KEYS.POST,
  };
  const done: number = stage === Stage.POSTED ? 4 : step - 1;
  return (
    <div className={classes.stepBar}>
      <span>
        {step}/4 · {tr(names[step])}
      </span>
      <div aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <i key={segment} className={segment <= done ? classes.done : segment === step ? classes.now : ""} />
        ))}
      </div>
    </div>
  );
}

export type Step = 1 | 2 | 3 | 4;
export const stepOf: (stage: Stage) => Step = (stage: Stage): Step =>
  stage === Stage.PROMPT ? 1 : stage === Stage.IMAGES ? 2 : stage === Stage.REVIEW ? 3 : 4;
