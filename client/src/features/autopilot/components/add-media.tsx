import type { Notify, State } from "@/shared/types";
import type { FlowResult } from "@/features/studio";
import { api, uploadMedia } from "@/shared/api";
import { FileDropZone } from "@/shared/components";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { errorMessage, MEDIA_ACCEPT } from "@/shared/utils";
import { useState, type JSX } from "react";

/** Uploads one file and makes a post from it. Returns why the AI could not write the caption, if so. */
async function addPost(picked: File): Promise<string | null> {
  const { id } = await uploadMedia<FlowResult>("/api/results/upload", picked);
  return (await api<{ captionError: string | null }>("/api/autopilot/posts", { json: { resultId: id } })).captionError;
}

/** The user's own pictures and videos: every file becomes a post that waits for a yes. */
export function AddMedia({ notify, onAdded }: { notify: Notify; onAdded: () => Promise<void> }): JSX.Element {
  const [step, setStep]: State<{ now: number; of: number } | null> = useState<{ now: number; of: number } | null>(null);

  async function add(files: File[]): Promise<void> {
    let added: number = 0;
    let captionError: string | null = null;
    // One after another: each caption is one call to the AI, and free keys allow only a few a minute.
    for (const [index, file] of files.entries()) {
      setStep({ now: index + 1, of: files.length });
      try {
        captionError = (await addPost(file)) ?? captionError;
        added++;
      } catch (error) {
        notify(errorMessage(error), "error");
      }
      await onAdded();
    }
    setStep(null);
    if (captionError)
      notify(tr(I18N_KEYS.ADDED_WITHOUT_CAPTION_VALUE1, { value1: translateExternalText(captionError) }), "error");
    else if (added) notify(tr(I18N_KEYS.ADDED_VALUE1, { value1: added }));
  }

  return (
    <FileDropZone
      label={tr(I18N_KEYS.ADD_MEDIA)}
      accept={MEDIA_ACCEPT}
      multiple
      disabled={step !== null}
      onFiles={(files) => void add(files)}
    >
      {step
        ? tr(I18N_KEYS.ADDING_VALUE1_OF_VALUE2, { value1: step.now, value2: step.of })
        : tr(I18N_KEYS.ADD_MEDIA_HINT)}
    </FileDropZone>
  );
}
