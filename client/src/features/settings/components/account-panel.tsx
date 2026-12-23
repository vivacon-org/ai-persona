import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { Panel, Button } from "@/shared/components";
import { api } from "@/shared/api";
import type { AuthStatus, State, TabProps } from "@/shared/types";
import { useEffect, useState, type JSX } from "react";
import { AccountRow } from "./account-row";
import { ChangePasswordDialog } from "./change-password-dialog";
import { ConfirmDialog } from "./confirm-dialog";
import { DeleteAccountDialog } from "./delete-account-dialog";
import { TwoFactorSettings } from "./two-factor-settings";

type OpenDialog = "password" | "other-devices" | "log-out" | "delete" | null;

/** Who is logged in, and one row each for the password, two-factor login, other devices and deleting the account. Every action is a dialog. */
export function AccountPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [email, setEmail]: State<string | null> = useState<string | null>(null);
  const [dialog, setDialog]: State<OpenDialog> = useState<OpenDialog>(null);
  const close = (): void => setDialog(null);
  useEffect(() => {
    if (active)
      api<AuthStatus>("/api/auth/status")
        .then((status) => setEmail(status.email))
        .catch(() => {});
  }, [active]);
  return (
    <Panel title={tr(I18N_KEYS.ACCOUNT)}>
      <div className={classes.accountHead}>
        <i className={classes.personaInitial} aria-hidden="true">
          {email?.[0]?.toUpperCase()}
        </i>
        <div className={classes.accountRowText}>
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.LOGGED_IN_AS)}</span>
          <b>{email}</b>
        </div>
        <Button variant="danger" onClick={() => setDialog("log-out")}>
          {tr(I18N_KEYS.LOG_OUT)}
        </Button>
      </div>
      <ul className={classes.accountList}>
        <AccountRow icon="lock" title={tr(I18N_KEYS.PASSWORD)} hint={tr(I18N_KEYS.PASSWORD_ROW_HINT)}>
          <Button onClick={() => setDialog("password")}>{tr(I18N_KEYS.CHANGE_PASSWORD)}</Button>
        </AccountRow>
        <TwoFactorSettings notify={notify} active={active} />
        <AccountRow icon="devices" title={tr(I18N_KEYS.OTHER_DEVICES)} hint={tr(I18N_KEYS.OTHER_DEVICES_HINT)}>
          <Button onClick={() => setDialog("other-devices")}>{tr(I18N_KEYS.LOG_OUT_OTHER_DEVICES)}</Button>
        </AccountRow>
        <AccountRow icon="trash" title={tr(I18N_KEYS.DELETE_ACCOUNT)} hint={tr(I18N_KEYS.DELETE_ACCOUNT_HINT)}>
          <Button variant="danger" onClick={() => setDialog("delete")}>
            {tr(I18N_KEYS.DELETE_ACCOUNT)}
          </Button>
        </AccountRow>
      </ul>
      {dialog === "password" && (
        <ChangePasswordDialog
          email={email}
          onClose={close}
          onChanged={() => {
            close();
            notify(tr(I18N_KEYS.PASSWORD_CHANGED_OTHER_DEVICES));
          }}
        />
      )}
      {dialog === "other-devices" && (
        <ConfirmDialog
          icon="devices"
          title={tr(I18N_KEYS.LOG_OUT_OTHER_DEVICES)}
          text={tr(I18N_KEYS.LOG_OUT_OTHERS_ASK)}
          onClose={close}
          onConfirm={async () => {
            await api("/api/auth/logout-others", { method: "POST" });
            close();
            notify(tr(I18N_KEYS.OTHER_DEVICES_LOGGED_OUT));
          }}
        />
      )}
      {dialog === "delete" && (
        <DeleteAccountDialog
          onClose={close}
          onDeleted={() => {
            history.replaceState(null, "", location.pathname);
            location.reload();
          }}
        />
      )}
      {dialog === "log-out" && (
        <ConfirmDialog
          icon="log-out"
          title={tr(I18N_KEYS.LOG_OUT)}
          text={tr(I18N_KEYS.LOG_OUT_ASK)}
          onClose={close}
          onConfirm={async () => {
            await api("/api/auth/logout", { method: "POST" });
            location.reload();
          }}
        />
      )}
    </Panel>
  );
}
