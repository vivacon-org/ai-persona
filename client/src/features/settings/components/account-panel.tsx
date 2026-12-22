import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { Panel, Button } from "@/shared/components";
import { api } from "@/shared/api";
import type { AuthStatus, State, TabProps } from "@/shared/types";
import { errorMessage } from "@/shared/utils";
import { useEffect, useState, type JSX } from "react";
import { TwoFactorSettings } from "./two-factor-settings";

const PASSWORD_MIN: number = 8;

/** Who is logged in, change password (logs out the other devices), two-factor login, and log out here or elsewhere. */
export function AccountPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [email, setEmail]: State<string | null> = useState<string | null>(null);
  const [current, setCurrent]: State<string> = useState("");
  const [next, setNext]: State<string> = useState("");
  const [repeat, setRepeat]: State<string> = useState("");
  const [busy, setBusy]: State<boolean> = useState(false);
  useEffect(() => {
    if (active)
      api<AuthStatus>("/api/auth/status")
        .then((status) => setEmail(status.email))
        .catch(() => {});
  }, [active]);
  const changePassword: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next !== repeat) return notify(tr(I18N_KEYS.TWO_PASSWORDS_NOT_SAME), "error");
    setBusy(true);
    try {
      await api("/api/auth/password", { json: { current, next } });
      setCurrent("");
      setNext("");
      setRepeat("");
      notify(tr(I18N_KEYS.PASSWORD_CHANGED_OTHER_DEVICES));
    } catch (caught) {
      notify(errorMessage(caught), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={tr(I18N_KEYS.ACCOUNT)}>
      <div className={classes.col} style={{ gap: 14 }}>
        <div className={classes.row}>
          {email && (
            <span className={classes.small}>
              {tr(I18N_KEYS.LOGGED_IN_AS)} <b>{email}</b>
            </span>
          )}
          <span className={classes.grow} />
          <Button
            onClick={() =>
              api("/api/auth/logout-others", { method: "POST" }).then(
                () => notify(tr(I18N_KEYS.OTHER_DEVICES_LOGGED_OUT)),
                (caught: unknown) => notify(errorMessage(caught), "error"),
              )
            }
          >
            {tr(I18N_KEYS.LOG_OUT_OTHER_DEVICES)}
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" });
              location.reload();
            }}
          >
            {tr(I18N_KEYS.LOG_OUT)}
          </Button>
        </div>
        <form className={classes.accountForm} onSubmit={changePassword}>
          <h3 style={{ margin: 0 }}>{tr(I18N_KEYS.CHANGE_PASSWORD)}</h3>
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
              minLength={PASSWORD_MIN}
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
          </label>
          <label>
            {tr(I18N_KEYS.REPEAT_THE_NEW_PASSWORD)}
            <input
              type="password"
              autoComplete="new-password"
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
            />
          </label>
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.AT_LEAST_8_CHARACTERS)}</span>
          <div>
            <Button type="submit" disabled={busy || !current || next.length < PASSWORD_MIN || !repeat}>
              {busy ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.CHANGE_PASSWORD)}
            </Button>
          </div>
        </form>
        <TwoFactorSettings notify={notify} active={active} />
      </div>
    </Panel>
  );
}
