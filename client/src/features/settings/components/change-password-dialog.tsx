import classes from "@/features/settings/styles/classes";
import { useState, type JSX } from "react";
import { api } from "@/shared/api";
import { Button } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { AccountDialog } from "./account-dialog";

const PASSWORD_MIN = 8;

/** Changes the password, which logs out the other devices. */
export function ChangePasswordDialog({
  email,
  onClose,
  onChanged,
}: {
  email: string | null;
  onClose: () => void;
  onChanged: () => void;
}): JSX.Element {
  const [current, setCurrent]: State<string> = useState("");
  const [next, setNext]: State<string> = useState("");
  const [repeat, setRepeat]: State<string> = useState("");
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const submit = (): void => {
    if (next !== repeat) return setError(tr(I18N_KEYS.TWO_PASSWORDS_NOT_SAME));
    setError(null);
    void run(
      "password",
      async () => {
        await api("/api/auth/password", { json: { current, next } });
        onChanged();
      },
      setError,
    );
  };
  return (
    <AccountDialog
      icon="lock"
      title={tr(I18N_KEYS.CHANGE_PASSWORD)}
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
            variant="primary"
            disabled={Boolean(busy) || !current || next.length < PASSWORD_MIN || !repeat}
          >
            {busy ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.CHANGE_PASSWORD)}
          </Button>
        </>
      }
    >
      {/* For password managers: which account the new password belongs to. */}
      <input type="text" autoComplete="username" value={email ?? ""} readOnly hidden />
      <label>
        {tr(I18N_KEYS.CURRENT_PASSWORD)}
        <input
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </label>
      <label>
        {tr(I18N_KEYS.NEW_PASSWORD)}
        <input
          type="password"
          autoComplete="new-password"
          aria-describedby="new-password-rule"
          minLength={PASSWORD_MIN}
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
      </label>
      <span id="new-password-rule" className={joinClasses(classes.small, classes.muted)}>
        {tr(I18N_KEYS.AT_LEAST_8_CHARACTERS)}
      </span>
      <label>
        {tr(I18N_KEYS.REPEAT_THE_NEW_PASSWORD)}
        <input
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
      </label>
    </AccountDialog>
  );
}
