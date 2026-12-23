import classes from "@/features/settings/styles/classes";
import type { FormEvent, JSX, ReactNode } from "react";
import { CloseButton, Icon, Modal, StatusMessage } from "@/shared/components";
import { translateExternalText } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";

/** The look every dialog of the Account panel shares: icon and title, the content, what went wrong, then the buttons. */
export function AccountDialog({
  icon,
  title,
  error,
  locked = false,
  onClose,
  onSubmit,
  actions,
  children,
}: {
  icon: string;
  title: string;
  error?: string | null;
  /** While true the dialog cannot be closed: work is running, or it shows something only once. */
  locked?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  actions: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <Modal title={title} onClose={onClose} dismissible={!locked}>
      <form
        className={joinClasses(classes.dialogText, classes.accountDialog)}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className={classes.accountDialogHead}>
          <span className={classes.accountIcon}>
            <Icon name={icon} />
          </span>
          <h2>{title}</h2>
          <CloseButton onClick={onClose} disabled={locked} />
        </div>
        {children}
        {error && <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>}
        <footer>{actions}</footer>
      </form>
    </Modal>
  );
}
