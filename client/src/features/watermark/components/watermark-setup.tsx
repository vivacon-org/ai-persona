import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Surface, Button, Spinner } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { useId, type ComponentProps, type ReactNode, type JSX } from "react";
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
}): JSX.Element {
  const titleId: string = useId();
  return (
    <Surface as="section" className={classes.wmSetup} aria-labelledby={titleId}>
      <h2 id={titleId} style={{ marginTop: 0 }}>
        {tr(I18N_KEYS.NUMBER_1_ADD_MEDIA)}
      </h2>
      <MediaInput {...media} />
      <div className={classes.wmFields}>{processorFields}</div>
      <p className={joinClasses(classes.small, classes.muted)} style={{ margin: "10px 0 14px" }}>
        {tr(I18N_KEYS.PROCESSES_ONE_ITEM_TIME)}
      </p>
      <div className={classes.row}>
        <Button type="button" variant="primary" className={classes.grow} disabled={!canStart} onClick={onStart}>
          {running ? (
            <>
              <Spinner /> <span className={classes.statusLabel}>{tr(I18N_KEYS.PROCESSING_QUEUE)}</span>
            </>
          ) : pendingCount > 1 ? (
            tr(I18N_KEYS.REMOVE_WATERMARK_VALUE1_ITEMS, { value1: pendingCount })
          ) : (
            tr(I18N_KEYS.REMOVE_WATERMARK)
          )}
        </Button>
        {running && (
          <Button type="button" variant="danger" onClick={onStop}>
            {tr(I18N_KEYS.STOP_QUEUE)}
          </Button>
        )}
      </div>
    </Surface>
  );
}
