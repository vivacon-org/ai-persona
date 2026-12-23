import { useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { Button, Icon, Modal, ModalHeader, ProgressBar, RefreshButton, StatusMessage } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import type { StudioWatermarkProps } from "@/shared/types/studio-watermark";
import { useStudioWatermark } from "@/features/watermark/hooks/use-studio-watermark";
import classes from "@/features/watermark/styles/classes";
import type { WatermarkMode } from "@/features/watermark/types";
import { ActivityPanel } from "./activity-panel";
import { PreviewModal } from "./preview-modal";

type Dialog = "log" | "preview" | null;

export function StudioWatermark(props: StudioWatermarkProps): JSX.Element {
  const [open, setOpen]: State<boolean> = useState(false);
  const [dialog, setDialog]: State<Dialog> = useState<Dialog>(null);
  const job: ReturnType<typeof useStudioWatermark> = useStudioWatermark(props);
  const { item, busy, activity, running, endpoint } = job;
  const loading: boolean = busy === "start" || (!!job.job && activity.isPending);
  const disabled: boolean = !!busy || props.disabled;
  const complete: boolean = item?.status === "completed" && !!item.result;
  const label: string = tr(job.job || job.failure ? I18N_KEYS.RETRY : I18N_KEYS.REMOVE_WATERMARK);
  const close: () => void = () => setDialog(null);
  const select: (mode: WatermarkMode) => void = (mode) => {
    setOpen(false);
    void job.start(mode);
  };
  const panel: (display: "inline" | "log") => JSX.Element = (display) => {
    if (loading)
      return (
        <div role="status">
          {tr(I18N_KEYS.SENDING)}
          <ProgressBar label={tr(I18N_KEYS.WATERMARK_REMOVAL)} value={null} />
        </div>
      );
    if (!item) return <StatusMessage tone="error">{activity.error?.message ?? job.failure}</StatusMessage>;
    return (
      <ActivityPanel
        display={display}
        endpoint={endpoint}
        items={[]}
        activeItem={item}
        allLogs={job.logs}
        {...(job.script ? { customScript: job.script } : {})}
        onScriptDecision={job.decide}
        decidingItemId={busy ? item.id : null}
        notify={props.notify}
      />
    );
  };
  return (
    <div className={classes.wmStudio}>
      <div className={classes.row}>
        <div
          className={classes.wmMethods}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
          }}
          onKeyDown={(event) => {
            if (open && event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
              event.currentTarget.querySelector("button")?.focus();
            }
          }}
        >
          <Button disabled={disabled || running || loading} aria-expanded={open} onClick={() => setOpen(!open)}>
            {running || loading ? tr(I18N_KEYS.REMOVE_WATERMARK) : label}
            <Icon name="chevron-down" size={14} />
          </Button>
          {open && (
            <div role="group" aria-label={label} className={classes.wmChoices}>
              <Button disabled={!props.features.watermarkGeneralTab} onClick={() => select("general")}>
                {tr(I18N_KEYS.BY_AI)}
              </Button>
              <Button disabled={!props.features.watermarkCustomAvailable} onClick={() => select("custom")}>
                {tr(I18N_KEYS.BY_SCRIPT)}
              </Button>
              {!props.features.watermarkGeneralTab && <small>{tr(I18N_KEYS.AI_REMOVAL_DISABLED_SERVER)}</small>}
              {!props.features.watermarkCustomAvailable && (
                <small>{tr(I18N_KEYS.SCRIPT_REMOVAL_DISABLED_SERVER)}</small>
              )}
            </div>
          )}
        </div>
        {running && (
          <Button disabled={disabled || item?.cancel} onClick={() => void job.stop()}>
            {tr(I18N_KEYS.STOP)}
          </Button>
        )}
        {(job.job || loading || job.failure) && (
          <Button variant="link" onClick={() => setDialog("log")}>
            {tr(I18N_KEYS.SHOW_LOG)}
          </Button>
        )}
      </div>
      {(job.job || loading) && panel("inline")}
      {job.failure && <StatusMessage tone="error">{job.failure}</StatusMessage>}
      {activity.error && (
        <div className={classes.row}>
          {item && <StatusMessage tone="error">{activity.error.message}</StatusMessage>}
          <RefreshButton refreshing={activity.isFetching} onClick={() => void activity.refetch()} />
        </div>
      )}
      {complete && !loading && (
        <div className={classes.row}>
          <Button onClick={() => setDialog("preview")}>{tr(I18N_KEYS.PREVIEW)}</Button>
          <Button variant="primary" disabled={disabled} onClick={() => void job.accept()}>
            {tr(busy === "accept" ? I18N_KEYS.SAVING : I18N_KEYS.ACCEPT)}
          </Button>
        </div>
      )}
      {dialog === "log" &&
        createPortal(
          <Modal title={tr(I18N_KEYS.WATERMARK_REMOVAL)} onClose={close} wide>
            <ModalHeader heading={tr(I18N_KEYS.WATERMARK_REMOVAL)} onClose={close} />
            <div className={classes.modalScroll}>{panel("log")}</div>
          </Modal>,
          document.body,
        )}
      {dialog === "preview" &&
        item?.result &&
        createPortal(<PreviewModal endpoint={endpoint} item={item} onClose={close} />, document.body)}
    </div>
  );
}
