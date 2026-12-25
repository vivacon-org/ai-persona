import classes from "@/features/autopilot/styles/classes";
import type { AutopilotRun } from "@/features/autopilot/types";
import { Button, FileDropZone } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { MEDIA_ACCEPT } from "@/shared/utils";
import { useState, type JSX } from "react";
import { PromptToCopy } from "./prompt-to-copy";

/**
 * The missing slides of a carousel, each with its prompt and a place for its file. The files are sent together: the run
 * takes no other file while it works on one.
 */
export function OwnSlides({
  run: { wanted, slides },
  busy,
  notify,
  onAdd,
  onLeaveOut,
}: {
  run: AutopilotRun;
  busy: boolean;
  /** By the index of the wanted file. */
  onAdd: (files: ReadonlyMap<number, File>) => void;
  onLeaveOut: () => void;
} & Pick<TabProps, "notify">): JSX.Element {
  const [chosen, setChosen]: State<ReadonlyMap<number, File>> = useState<ReadonlyMap<number, File>>(new Map());
  const ready: ReadonlyMap<number, File> = new Map(
    [...chosen].filter(([at]) => wanted.some(({ index }) => index === at)),
  );
  /** Several files at once fill the slides from this one on. */
  const choose = (from: number, files: readonly File[]): void =>
    setChosen((before) => {
      const next: Map<number, File> = new Map(before);
      wanted.slice(from).forEach(({ index }, offset) => {
        const file: File | undefined = files[offset];
        if (file) next.set(index, file);
      });
      return next;
    });
  return (
    <div className={classes.ownMedia}>
      <p>{tr(I18N_KEYS.OWN_SLIDES_EXPLAINED)}</p>
      <ol className={classes.ownSlides}>
        {wanted.map(({ place, index, media, prompt }, at) => (
          <li key={index}>
            <h4>
              {tr(I18N_KEYS.SLIDE_VALUE1, { value1: place + 1 })} ·{" "}
              {tr(media === "video" ? I18N_KEYS.VIDEO : I18N_KEYS.STAGE_PICTURE)}
            </h4>
            <PromptToCopy prompt={prompt} notify={notify} />
            <FileDropZone
              label={tr(I18N_KEYS.ADD_OWN_SLIDE, { value1: place + 1 })}
              accept={MEDIA_ACCEPT}
              multiple
              disabled={busy}
              onFiles={(files) => choose(at, files)}
            >
              {ready.get(index)?.name ?? tr(I18N_KEYS.DROP_OWN_SLIDE)}
            </FileDropZone>
          </li>
        ))}
      </ol>
      <div className={classes.row}>
        <Button variant="primary" disabled={busy || !ready.size} onClick={() => onAdd(ready)}>
          {busy ? tr(I18N_KEYS.UPLOADING_MEDIA) : tr(I18N_KEYS.GO_ON_WITH_FILES, { value1: ready.size })}
        </Button>
        {slides.some(({ resultId }) => resultId) && (
          <Button disabled={busy} onClick={onLeaveOut}>
            {tr(I18N_KEYS.LEAVE_OUT_SLIDES)}
          </Button>
        )}
      </div>
    </div>
  );
}
