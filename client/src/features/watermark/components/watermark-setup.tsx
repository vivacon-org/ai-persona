import { I18N_KEYS, tr } from "@/shared/i18n";
import { useId, type ComponentProps, type ReactNode } from "react";
import { MediaInput } from "./media-input";

export function WatermarkSetup({
  media,
  processorFields,
  running,
  canStart,
  pendingCount,
  onStart,
  onStop,
}: {
  media: ComponentProps<typeof MediaInput>;
  processorFields: ReactNode;
  running: boolean;
  canStart: boolean;
  pendingCount: number;
  onStart: () => void;
  onStop: () => void;
}) {
  const titleId: string = useId();
  return (
    <section className="panel wm-setup" aria-labelledby={titleId}>
      <h2 id={titleId} style={{ marginTop: 0 }}>
        {tr(I18N_KEYS.NUMBER_1_ADD_MEDIA)}
      </h2>
      <MediaInput {...media} />
      <div className="wm-fields">{processorFields}</div>
      <p className="small muted" style={{ margin: "10px 0 14px" }}>
        {tr(I18N_KEYS.PROCESSES_ONE_ITEM_TIME)}
      </p>
      <div className="row">
        <button type="button" className="primary grow" disabled={!canStart} onClick={onStart}>
          {running ? (
            <>
              <span className="spinner" /> <span className="status-label">{tr(I18N_KEYS.PROCESSING_QUEUE)}</span>
            </>
          ) : pendingCount > 1 ? (
            tr(I18N_KEYS.REMOVE_WATERMARK_VALUE1_ITEMS, { value1: pendingCount })
          ) : (
            tr(I18N_KEYS.REMOVE_WATERMARK)
          )}
        </button>
        {running && (
          <button type="button" className="danger" onClick={onStop}>
            {tr(I18N_KEYS.STOP_QUEUE)}
          </button>
        )}
      </div>
    </section>
  );
}
