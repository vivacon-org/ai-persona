import classes from "@/features/settings/styles/classes";
import { useEffect, useState, type JSX } from "react";
import { api, request } from "@/shared/api";
import { Button, Modal, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { Persona, State } from "@/shared/types";
import { errorMessage } from "@/shared/utils";

/** The same letters typed on another keyboard (accents as one or two characters) or in another case still match. */
const plain: (text: string) => string = (text: string): string => text.trim().normalize("NFC").toLocaleLowerCase();

/** Says what goes for good, and deletes only after the user typed the persona's name. */
export function DeletePersona({
  persona,
  onClose,
  onDeleted,
}: {
  persona: Persona;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}): JSX.Element {
  const path: string = `/api/personas/${encodeURIComponent(persona.id)}`;
  const [scheduled, setScheduled]: State<number | null> = useState<number | null>(null);
  const [typed, setTyped]: State<string> = useState("");
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const title: string = tr(I18N_KEYS.DELETE_PERSONA_TITLE, { value1: persona.name });

  useEffect(() => {
    // request, not api: a cached answer could miss a post scheduled since.
    request<{ scheduledPosts: number }>(`${path}/deletion`).then(
      (result) => setScheduled(result.scheduledPosts),
      (reason: unknown) => setError(errorMessage(reason)),
    );
  }, [path]);

  // The server said no before anything was typed.
  if (error && scheduled === null)
    return (
      <Modal title={title} onClose={onClose}>
        <div className={classes.dialogText}>
          <h2>{title}</h2>
          <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>
          <div className={classes.row}>
            <Button onClick={onClose}>{tr(I18N_KEYS.CLOSE)}</Button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal title={title} onClose={onClose} dismissible={!busy}>
      <form
        className={classes.dialogText}
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          void run(
            "delete",
            async () => {
              await api(path, { method: "DELETE" });
              await onDeleted();
            },
            setError,
          );
        }}
      >
        <h2>{title}</h2>
        <p>{tr(I18N_KEYS.DELETE_PERSONA_LOSES)}</p>
        <p className={classes.muted}>{tr(I18N_KEYS.DELETE_PERSONA_KEEPS)}</p>
        {!!scheduled && <p className={classes.warnText}>{tr(I18N_KEYS.SCHEDULED_POSTS_LOST, { value1: scheduled })}</p>}
        {error && <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>}
        <label className={classes.col}>
          {tr(I18N_KEYS.TYPE_VALUE1_TO_CONFIRM, { value1: persona.name })}
          <input
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <div className={classes.row}>
          <Button
            variant="danger"
            type="submit"
            disabled={!!busy || scheduled === null || plain(typed) !== plain(persona.name)}
          >
            {busy ? tr(I18N_KEYS.DELETING) : tr(I18N_KEYS.DELETE_FOR_GOOD)}
          </Button>
          <Button disabled={!!busy} onClick={onClose}>
            {tr(I18N_KEYS.CANCEL)}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
