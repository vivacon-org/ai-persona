import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Button, Icon } from "@/shared/components";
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
  latest = stepOf(stage),
  onStep,
}: {
  stage: Stage;
  current?: Step;
  latest?: Step;
  onStep?: (step: Step) => void;
}): JSX.Element {
  const labels: [Step, string][] = [
    [1, tr(I18N_KEYS.PROMPT)],
    [2, tr(I18N_KEYS.GENERATE)],
    [3, tr(I18N_KEYS.FLOW_IMAGES)],
    [4, tr(I18N_KEYS.POST)],
  ];
  return (
    <ol className={classes.steps} aria-label={tr(I18N_KEYS.STEPS)}>
      {labels.map(([stepNumber, label]) => {
        const done: boolean = stepNumber < latest || (stage === Stage.POSTED && stepNumber < 4);
        const active: boolean = current === undefined ? !done && stepNumber === latest : stepNumber === current;
        const completedLabel: string | undefined = done ? label + " · " + tr(I18N_KEYS.COMPLETED) : undefined;
        const content: JSX.Element = (
          <>
            <span className={classes.stepMarker} aria-hidden="true">
              {done ? <Icon name="check" size={14} /> : stepNumber}
            </span>
            <span>{label}</span>
          </>
        );
        return (
          <li
            key={stepNumber}
            className={joinClasses(done && classes.done, active && classes.current)}
            aria-label={onStep ? undefined : (completedLabel ?? label)}
            aria-current={!onStep && active ? "step" : undefined}
          >
            {onStep ? (
              <Button
                disabled={stepNumber > latest}
                aria-current={active ? "step" : undefined}
                aria-label={completedLabel}
                onClick={() => onStep(stepNumber)}
              >
                {content}
              </Button>
            ) : (
              <span>{content}</span>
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
