import classes from "@/features/settings/styles/classes";
import { useEffect, useState, type JSX } from "react";
import { request } from "@/shared/api";
import { Button, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { errorMessage } from "@/shared/utils";
import { AccountDialog } from "./account-dialog";

type AccountDeletion = { personas: string[]; scheduledPosts: number; asksCode: boolean };

/** Says what goes for good, and deletes the account after the user gave the password (and a login code, when on). */
export function DeleteAccountDialog({
  onClose,
  onDeleted,
}: {
  onClose: () => void;
  onDeleted: () => void;
}): JSX.Element {
  const [deletion, setDeletion]: State<AccountDeletion | null> = useState<AccountDeletion | null>(null);
  const [password, setPassword]: State<string> = useState("");
  const [code, setCode]: State<string> = useState("");
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  useEffect(() => {
    request<AccountDeletion>("/api/auth/account/deletion").then(setDeletion, (reason: unknown) =>
      setError(errorMessage(reason)),
    );
  }, []);
  const submit = (): void => {
    setError(null);
    void run(
      "delete",
      async () => {
        await request("/api/auth/account/delete", { json: { password, code } });
        onDeleted();
      },
      (message) => {
        setCode("");
        setError(message);
      },
    );
  };
  return (
    <AccountDialog
      icon="trash"
      title={tr(I18N_KEYS.DELETE_ACCOUNT)}
      error={error}
      locked={Boolean(busy)}
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <Button disabled={Boolean(busy)} onClick={onClose}>
            {tr(I18N_KEYS.CANCEL)}
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={Boolean(busy) || !deletion || !password || (deletion.asksCode && !code.trim())}
          >
            {busy ? tr(I18N_KEYS.DELETING) : tr(I18N_KEYS.DELETE_FOR_GOOD)}
          </Button>
        </>
      }
    >
      {!deletion ? (
        !error && <StatusMessage tone="loading" />
      ) : (
        <>
          <p>{tr(I18N_KEYS.DELETE_ACCOUNT_LOSES, { value1: deletion.personas.join(", ") })}</p>
          <p className={classes.muted}>{tr(I18N_KEYS.DELETE_ACCOUNT_KEEPS)}</p>
          {deletion.scheduledPosts > 0 && (
            <p className={classes.warnText}>
              {tr(I18N_KEYS.SCHEDULED_POSTS_LOST, { value1: deletion.scheduledPosts })}
            </p>
          )}
          <label>
            {tr(I18N_KEYS.CURRENT_PASSWORD)}
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {deletion.asksCode && (
            <label>
              {tr(I18N_KEYS.CODE_OR_RECOVERY_CODE)}
              <input
                autoComplete="one-time-code"
                maxLength={40}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
          )}
        </>
      )}
    </AccountDialog>
  );
}
