import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { FormEvent, JSX, ReactNode } from "react";
import { Button } from "./button";
import { Modal } from "./modal";
import { ModalHeader } from "./modal-header";
import { StatusMessage } from "./status-message";

/** A small form in a dialog: the fields, what went wrong, Cancel and one action. */
export function FormDialog({
  title,
  action,
  danger = false,
  error = null,
  busy = false,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  action: string;
  danger?: boolean;
  error?: string | null;
  busy?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <Modal title={title} onClose={onClose} dismissible={!busy}>
      <ModalHeader heading={title} onClose={onClose} closeDisabled={busy} />
      <form
        className={joinClasses(classes.dialogText, classes.formFields, classes.modalScroll)}
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {error && <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>}
        <footer className={classes.row}>
          <span className={classes.grow} />
          <Button disabled={busy} onClick={onClose}>
            {tr(I18N_KEYS.CANCEL)}
          </Button>
          <Button type="submit" variant={danger ? "danger" : "primary"} disabled={busy}>
            {action}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
