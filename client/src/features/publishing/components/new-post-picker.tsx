import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import { MediaThumbnail, Modal, ModalHeader, NotificationBadge, Button } from "@/shared/components";
import { resultPreview } from "@/shared/utils";
import { useState } from "react";
import type { FlowResult } from "@/features/studio";

/** Picks reviewed media in order for a new post or carousel. */
export function NewPostPicker({
  ready,
  onClose,
  onCreate,
}: {
  ready: FlowResult[];
  onClose: () => void;
  onCreate: (ids: string[]) => void;
}) {
  const [chosen, setChosen]: State<string[]> = useState<string[]>([]);
  const media: PreviewMedia[] = ready.map((r, index) =>
    resultPreview(r.file, tr(I18N_KEYS.APPROVED_FLOW_RESULT_LOWERCASE, { value1: index + 1 })),
  );
  return (
    <Modal title={tr(I18N_KEYS.NEW_POST)} onClose={onClose}>
      <ModalHeader heading={tr(I18N_KEYS.NEW_POST)} onClose={onClose}>
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.CHOOSE_10_PHOTOS_VIDEOS)}</span>
      </ModalHeader>
      <div className={joinClasses(classes.pickgrid, classes.modalScroll)}>
        {ready.map((r, index) => {
          const n: number = chosen.indexOf(r.id);
          return (
            <div key={r.id} className={joinClasses(classes.pick, classes.col, n >= 0 ? classes.selected : "")}>
              <MediaThumbnail items={media} index={index} />
              {n >= 0 && <NotificationBadge className={classes.order}>{n + 1}</NotificationBadge>}
              <Button
                type="button"
                aria-pressed={n >= 0}
                aria-label={tr(I18N_KEYS.SELECT_FLOW_RESULT_POST, { value1: index + 1 })}
                disabled={n < 0 && chosen.length >= 10}
                onClick={() =>
                  setChosen((current) =>
                    current.includes(r.id) ? current.filter((id) => id !== r.id) : [...current, r.id].slice(0, 10),
                  )
                }
              >
                {n >= 0 ? tr(I18N_KEYS.REMOVE) : tr(I18N_KEYS.ADD_TO_POST)}
              </Button>
            </div>
          );
        })}
      </div>
      <footer className={classes.bar}>
        <div className={classes.grow} />
        <Button variant="primary" disabled={!chosen.length} onClick={() => onCreate(chosen)}>
          {chosen.length > 1
            ? tr(I18N_KEYS.CREATE_CAROUSEL_ITEMS, { value1: chosen.length })
            : tr(I18N_KEYS.CREATE_POST)}
        </Button>
      </footer>
    </Modal>
  );
}
