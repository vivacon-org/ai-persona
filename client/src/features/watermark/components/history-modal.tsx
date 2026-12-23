import { useEffect, useState, type JSX } from "react";
import classes from "@/features/watermark/styles/classes";
import type { WatermarkHistoryEntry, WatermarkHistoryPage } from "@/features/watermark/types";
import type { CustomWatermarkScript } from "@/features/watermark/utils/custom-scripts";
import { api } from "@/shared/api";
import { Button, Modal, ModalHeader } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { HistoryEntry } from "./history-entry";

/** Every attempt of this mode, newest first, also of files that are no longer on the list. */
export function HistoryModal({
  endpoint,
  scripts,
  onClose,
}: {
  endpoint: string;
  scripts: readonly CustomWatermarkScript[];
  onClose: () => void;
}): JSX.Element {
  const [attempts, setAttempts]: State<WatermarkHistoryEntry[] | null> = useState<WatermarkHistoryEntry[] | null>(null);
  const [next, setNext]: State<string | null> = useState<string | null>(null);
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();

  const load: (after: string | null) => void = (after) => {
    setError(null);
    void run(
      "load",
      async () => {
        const query: string = after ? `?after=${encodeURIComponent(after)}` : "";
        const page: WatermarkHistoryPage = await api<WatermarkHistoryPage>(`${endpoint}/history${query}`);
        setAttempts((shown) => (after && shown ? [...shown, ...page.attempts] : page.attempts));
        setNext(page.next);
      },
      setError,
    );
  };
  useEffect(() => load(null), [endpoint]);

  return (
    <Modal title={tr(I18N_KEYS.ATTEMPT_HISTORY)} className={classes.wmScriptsModal} onClose={onClose}>
      <ModalHeader heading={tr(I18N_KEYS.ATTEMPT_HISTORY)} onClose={onClose} />
      <p className={joinClasses(classes.small, classes.muted, classes.wmHistoryHint)}>
        {tr(I18N_KEYS.ATTEMPT_HISTORY_HINT)}
      </p>
      <div className={classes.modalScroll}>
        {attempts?.length === 0 && (
          <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.NO_ATTEMPTS_YET)}</p>
        )}
        {!attempts && !error && (
          <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.LOADING_ELLIPSIS)}</p>
        )}
        <div className={classes.wmScriptsList} role="list">
          {attempts?.map((attempt) => (
            <HistoryEntry key={attempt.id} endpoint={endpoint} scripts={scripts} attempt={attempt} />
          ))}
        </div>
        {error && <p className={joinClasses(classes.small, classes.errorText)}>{error}</p>}
        {(next || (error && !attempts)) && (
          <div className={classes.wmHistoryMore}>
            <Button disabled={Boolean(busy)} onClick={() => load(next)}>
              {tr(next ? I18N_KEYS.LOAD_MORE : I18N_KEYS.RETRY)}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
