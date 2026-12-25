import classes from "@/features/autopilot/styles/classes";
import type { AutopilotRun, AutopilotView, WantedFile } from "@/features/autopilot/types";
import type { FlowResult } from "@/features/studio";
import { api, uploadMedia } from "@/shared/api";
import { FileDropZone } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { TabProps } from "@/shared/types";
import { IMAGE_ACCEPT, VIDEO_ACCEPT } from "@/shared/utils";
import type { JSX } from "react";
import { OwnSlides } from "./own-slides";
import { PromptToCopy } from "./prompt-to-copy";

/** The free way on when no AI can make the picture or clip: the user makes it elsewhere, and the run takes it from there. */
export function OwnMedia({
  run,
  notify,
  onChanged,
}: {
  run: AutopilotRun;
  onChanged: () => Promise<void>;
} & Pick<TabProps, "notify">): JSX.Element | null {
  const [busy, act] = useBusy();
  const send = (work: () => Promise<void>): void => {
    void act(
      "add",
      async () => {
        await work();
        await onChanged();
      },
      (message) => notify(message, "error"),
    );
  };
  const add = (files: ReadonlyMap<number, File>): void =>
    send(async () => {
      const resultIds: string[] = [];
      for (const [index, file] of files) {
        const path: string = `/api/candidates/${run.candidateId}/results`;
        // slide: which picture of the trend the idea is for.
        resultIds.push((await uploadMedia<FlowResult>(path, file, { slide: String(index) })).id);
      }
      await api<AutopilotView>(`/api/autopilot/runs/${run.id}/media`, { json: { resultIds } });
    });
  const leaveOut = (): void =>
    send(async () => {
      await api<AutopilotView>(`/api/autopilot/runs/${run.id}/leave-out`, { json: {} });
    });

  const [wanted]: WantedFile[] = run.wanted;
  if (!wanted) return null;
  if (run.slides.length > 1)
    return <OwnSlides run={run} busy={busy !== null} notify={notify} onAdd={add} onLeaveOut={leaveOut} />;
  const video: boolean = wanted.media === "video";
  return (
    <div className={classes.ownMedia}>
      <p>{tr(video ? I18N_KEYS.OWN_VIDEO_EXPLAINED : I18N_KEYS.OWN_PICTURE_EXPLAINED)}</p>
      <PromptToCopy prompt={wanted.prompt} notify={notify} />
      <FileDropZone
        label={tr(video ? I18N_KEYS.ADD_OWN_VIDEO : I18N_KEYS.ADD_OWN_PICTURE)}
        accept={video ? VIDEO_ACCEPT : IMAGE_ACCEPT}
        disabled={busy !== null}
        onFiles={([file]) => file && add(new Map([[wanted.index, file]]))}
      >
        {tr(busy ? I18N_KEYS.UPLOADING_MEDIA : video ? I18N_KEYS.DROP_OWN_VIDEO : I18N_KEYS.DROP_OWN_PICTURE)}
      </FileDropZone>
    </div>
  );
}
