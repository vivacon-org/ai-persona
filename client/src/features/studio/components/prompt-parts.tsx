import classes from "@/features/studio/styles/classes";
import type { Brief, BriefPart } from "@/features/studio/types";
import { joinPrompt, splitPrompt } from "@/features/studio/utils/prompt-parts";
import { Button } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { JSX } from "react";

/** The prompt of a video: one text, or numbered parts to make one by one when it is longer than one Flow clip. */
export function PromptParts({
  prompt,
  brief,
  onChange,
  onSave,
  onCopy,
}: {
  prompt: string;
  brief: Brief;
  onChange: (prompt: string) => void;
  onSave: () => void;
  onCopy: (text: string, openFlow: boolean) => void;
}): JSX.Element {
  const texts: string[] = splitPrompt(prompt);
  const parts: BriefPart[] = brief.parts ?? [];
  const several: boolean = texts.length > 1;
  const seconds: number = parts.reduce((total, part) => total + part.seconds, 0);
  return (
    <>
      {several && (
        <div className={classes.notice} role="status">
          <p>{tr(I18N_KEYS.VIDEO_NEEDS_PARTS, { value1: seconds, value2: texts.length })}</p>
          <p className={classes.small}>{tr(I18N_KEYS.JOIN_PARTS_HINT)}</p>
          {brief.music && <p className={classes.small}>{tr(I18N_KEYS.MUSIC_FOR_VIDEO, { value1: brief.music })}</p>}
        </div>
      )}
      {texts.map((text, index) => {
        const part: BriefPart | undefined = parts[index];
        const title: string = tr(I18N_KEYS.PART_OF_VIDEO, { value1: index + 1, value2: texts.length });
        return (
          <section key={index} className={classes.col}>
            {several && (
              <h3>
                {title}
                {part ? ` · ${part.seconds} s` : ""}
              </h3>
            )}
            <textarea
              rows={several ? 8 : 12}
              value={text}
              aria-label={several ? title : tr(I18N_KEYS.FLOW_VIDEO_PROMPT)}
              onChange={(event) =>
                onChange(joinPrompt(texts.map((old, at) => (at === index ? event.target.value : old))))
              }
              onBlur={onSave}
            />
            {part?.onScreenText && (
              <p className={joinClasses(classes.small, classes.muted)}>
                {tr(I18N_KEYS.TEXT_IN_VIDEO, { value1: part.onScreenText })}
              </p>
            )}
            <div className={classes.row}>
              <Button variant="primary" onClick={() => onCopy(text, true)}>
                {tr(I18N_KEYS.COPY_OPEN_FLOW)}
              </Button>
              <Button onClick={() => onCopy(text, false)}>{tr(I18N_KEYS.COPY_PROMPT)}</Button>
            </div>
          </section>
        );
      })}
    </>
  );
}
