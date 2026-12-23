import { useState, type JSX } from "react";
import { Button } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { AccountDialog } from "./account-dialog";

/** Asks before something that logs people out. Stays open, with the reason, when it fails. */
export function ConfirmDialog({
  icon,
  title,
  text,
  onConfirm,
  onClose,
}: {
  icon: string;
  title: string;
  text: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  return (
    <AccountDialog
      icon={icon}
      title={title}
      error={error}
      locked={Boolean(busy)}
      onClose={onClose}
      onSubmit={() => {
        setError(null);
        void run("confirm", onConfirm, setError);
      }}
      actions={
        <>
          <Button disabled={Boolean(busy)} onClick={onClose}>
            {tr(I18N_KEYS.CANCEL)}
          </Button>
          <Button type="submit" variant="danger" disabled={Boolean(busy)}>
            {title}
          </Button>
        </>
      }
    >
      <p>{text}</p>
    </AccountDialog>
  );
}
