import { FormDialog, NativeSelect } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useState, type JSX } from "react";

const ALL: number = -1;

/** What should be different in the next try, and which slide of a carousel it is about. */
export function RedoDialog({
  slides,
  onClose,
  onRedo,
}: {
  /** How many the post has. */
  slides: number;
  onClose: () => void;
  onRedo: (note: string, slide?: number) => void;
}): JSX.Element {
  const [slide, setSlide]: State<number> = useState(ALL);
  const [note, setNote]: State<string> = useState("");
  const title: string = tr(I18N_KEYS.MAKE_ANOTHER_ONE);
  return (
    <FormDialog
      title={title}
      action={title}
      onClose={onClose}
      onSubmit={() => onRedo(note, slide === ALL ? undefined : slide)}
    >
      {slides > 1 && (
        <label>
          {tr(I18N_KEYS.REDO_WHICH)}
          <NativeSelect
            value={slide}
            options={[
              { value: ALL, label: tr(I18N_KEYS.WHOLE_CAROUSEL) },
              ...Array.from({ length: slides }, (_, place) => ({
                value: place,
                label: tr(I18N_KEYS.SLIDE_VALUE1, { value1: place + 1 }),
              })),
            ]}
            onChange={setSlide}
          />
        </label>
      )}
      <label>
        {tr(I18N_KEYS.WHAT_SHOULD_BE_DIFFERENT)}
        <textarea rows={3} maxLength={500} autoFocus value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <p>{tr(I18N_KEYS.REDO_COSTS_AGAIN)}</p>
    </FormDialog>
  );
}
