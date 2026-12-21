import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Button } from "@/shared/components";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, AuthStatus } from "@/shared/types";
import { useState, type JSX } from "react";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/utils";

function translateLoginError(message: string): string {
  const retry: RegExpMatchArray | null = /^Too many tries\. Wait (\d+) s\.$/.exec(message);
  return retry?.[1] ? tr(I18N_KEYS.TOO_MANY_TRIES_WAIT, { value1: retry[1] }) : translateExternalText(message);
}

function LegalLinks() {
  return (
    <nav className={classes.small} aria-label="Legal" lang="en">
      <a href="/terms-of-service/">Terms of Service</a>
      {" · "}
      <a href="/privacy-policy/">Privacy Policy</a>
    </nav>
  );
}

/** Log in to the one account. There is no sign-up: the account is made on the server (npm run account). */
export function Login({ auth, onDone }: { auth: AuthStatus; onDone: () => void }): JSX.Element {
  const [email, setEmail]: State<string> = useState("");
  const [password, setPassword]: State<string> = useState("");
  const [error, setError]: State<string> = useState("");
  const [busy, setBusy]: State<boolean> = useState(false);
  const submit: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/login", { json: { email, password } });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };
  if (auth.needsSetup)
    return (
      <div className={classes.loginPage}>
        <div className={classes.loginCard}>
          <img className={joinClasses(classes.logo, classes.big)} src="/ai-persona-logo.png" alt="" />
          <h1>{tr(I18N_KEYS.NO_ACCOUNT_YET)}</h1>
          <p className={classes.muted}>
            {tr(I18N_KEYS.ACCOUNT_CREATED_SERVER_NOT)} <code>server/</code> {tr(I18N_KEYS.RUN)}{" "}
            <code>npm run account</code>
            {tr(I18N_KEYS.THEN_RELOAD_THIS_PAGE)}
          </p>
          <LegalLinks />
        </div>
      </div>
    );
  return (
    <div className={classes.loginPage}>
      <form className={classes.loginCard} onSubmit={submit}>
        <img className={joinClasses(classes.logo, classes.big)} src="/ai-persona-logo.png" alt="" />
        <h1>{tr(I18N_KEYS.WELCOME_BACK)}</h1>
        <p className={classes.muted}>{tr(I18N_KEYS.LOG_AI_PERSONA)}</p>
        <label>
          {tr(I18N_KEYS.EMAIL)}
          <input
            type="email"
            autoFocus
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          {tr(I18N_KEYS.PASSWORD)}
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error && (
          <p className={classes.errorText} role="alert">
            {translateLoginError(error)}
          </p>
        )}
        <Button variant="primary" type="submit" disabled={busy || !password || !email}>
          {busy ? "…" : tr(I18N_KEYS.LOG_IN)}
        </Button>
        <p className={joinClasses(classes.small, classes.muted)}>
          {tr(I18N_KEYS.FORGOT_THE_PASSWORD_RUN)} <code>npm run account</code> {tr(I18N_KEYS.ON_THE_SERVER)}
        </p>
        <LegalLinks />
      </form>
    </div>
  );
}
