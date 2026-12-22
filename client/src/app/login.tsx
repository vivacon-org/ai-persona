import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Button } from "@/shared/components";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, AuthStatus } from "@/shared/types";
import { useState, type JSX, type ReactNode } from "react";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/utils";

type Mode = "login" | "register" | "forgot";

const PASSWORD_MIN: number = 8;

function LegalLinks() {
  return (
    <nav className={classes.small} aria-label="Legal" lang="en">
      <a href="/terms-of-service/">Terms of Service</a>
      {" · "}
      <a href="/privacy-policy/">Privacy Policy</a>
    </nav>
  );
}

/** The card shared by the login, sign-up, forgot and reset pages. */
function AuthCard({
  title,
  intro,
  onSubmit,
  children,
}: {
  title: string;
  intro: string;
  onSubmit: (event: React.FormEvent) => void;
  children: ReactNode;
}) {
  return (
    <div className={classes.loginPage}>
      <form className={classes.loginCard} onSubmit={onSubmit}>
        <img className={joinClasses(classes.logo, classes.big)} src="/ai-persona-logo.png" alt="" />
        <h1>{title}</h1>
        <p className={classes.muted}>{intro}</p>
        {children}
        <LegalLinks />
      </form>
    </div>
  );
}

function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className={classes.errorText} role="alert">
      {translateExternalText(error)}
    </p>
  ) : null;
}

/** The second step of a login with two-factor on. */
function LoginCode({
  challenge,
  onDone,
  onBack,
}: {
  challenge: string;
  onDone: () => void;
  onBack: () => void;
}): JSX.Element {
  const [code, setCode]: State<string> = useState("");
  const [error, setError]: State<string> = useState("");
  const [busy, setBusy]: State<boolean> = useState(false);
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/login/code", { json: { challenge, code } });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
      setCode("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title={tr(I18N_KEYS.TWO_FACTOR_LOGIN)} intro={tr(I18N_KEYS.ENTER_LOGIN_CODE)} onSubmit={submit}>
      <label>
        {tr(I18N_KEYS.CODE_OR_RECOVERY_CODE)}
        <input
          autoFocus
          autoComplete="one-time-code"
          maxLength={40}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </label>
      <ErrorLine error={error} />
      <Button variant="primary" type="submit" disabled={busy || !code.trim()}>
        {busy ? "…" : tr(I18N_KEYS.LOG_IN)}
      </Button>
      <Button variant="link" onClick={onBack}>
        {tr(I18N_KEYS.BACK_TO_LOG_IN)}
      </Button>
    </AuthCard>
  );
}

/** Log in, create an account (when sign-up is open), or ask for a password reset link. */
export function Login({ auth, onDone }: { auth: AuthStatus; onDone: () => void }): JSX.Element {
  const [mode, setMode]: State<Mode> = useState<Mode>("login");
  const [email, setEmail]: State<string> = useState("");
  const [password, setPassword]: State<string> = useState("");
  const [error, setError]: State<string> = useState("");
  const [challenge, setChallenge]: State<string | null> = useState<string | null>(null);
  const [sent, setSent]: State<boolean> = useState(false);
  const [busy, setBusy]: State<boolean> = useState(false);
  const switchTo: (next: Mode) => void = (next: Mode) => {
    setMode(next);
    setError("");
    setSent(false);
    setPassword("");
  };
  const submit: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        await api("/api/auth/forgot", { json: { email } });
        setSent(true);
        return;
      }
      const answer: { challenge?: string } = await api(mode === "register" ? "/api/auth/register" : "/api/auth/login", {
        json: { email, password },
      });
      if (!answer.challenge) return onDone();
      setPassword("");
      setChallenge(answer.challenge);
    } catch (caught) {
      setError(errorMessage(caught));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };
  const emailField: JSX.Element = (
    <label>
      {tr(I18N_KEYS.EMAIL)}
      <input
        type="email"
        autoFocus
        autoComplete={mode === "register" ? "email" : "username"}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
    </label>
  );

  if (challenge) return <LoginCode challenge={challenge} onDone={onDone} onBack={() => setChallenge(null)} />;
  if (mode === "forgot")
    return (
      <AuthCard title={tr(I18N_KEYS.RESET_YOUR_PASSWORD)} intro={tr(I18N_KEYS.ENTER_EMAIL_SEND_LINK)} onSubmit={submit}>
        {sent ? (
          <p className={classes.okText} role="status">
            {tr(I18N_KEYS.IF_ACCOUNT_USES_EMAIL)}
          </p>
        ) : (
          <>
            {emailField}
            <ErrorLine error={error} />
            <Button variant="primary" type="submit" disabled={busy || !email}>
              {busy ? "…" : tr(I18N_KEYS.SEND_RESET_LINK)}
            </Button>
          </>
        )}
        <Button variant="link" onClick={() => switchTo("login")}>
          {tr(I18N_KEYS.BACK_TO_LOG_IN)}
        </Button>
      </AuthCard>
    );

  const registering: boolean = mode === "register";
  return (
    <AuthCard
      title={tr(registering ? I18N_KEYS.CREATE_YOUR_ACCOUNT : I18N_KEYS.WELCOME_BACK)}
      intro={tr(registering ? I18N_KEYS.SIGN_PLAN_MAKE_PUBLISH : I18N_KEYS.LOG_AI_PERSONA)}
      onSubmit={submit}
    >
      {emailField}
      <label>
        {tr(registering ? I18N_KEYS.NEW_PASSWORD : I18N_KEYS.PASSWORD)}
        <input
          type="password"
          autoComplete={registering ? "new-password" : "current-password"}
          minLength={registering ? PASSWORD_MIN : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {registering && (
        <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.AT_LEAST_8_CHARACTERS)}</p>
      )}
      <ErrorLine error={error} />
      <Button
        variant="primary"
        type="submit"
        disabled={busy || !email || !password || (registering && password.length < PASSWORD_MIN)}
      >
        {busy ? "…" : tr(registering ? I18N_KEYS.CREATE_ACCOUNT : I18N_KEYS.LOG_IN)}
      </Button>
      {!registering && (
        <Button variant="link" onClick={() => switchTo("forgot")}>
          {tr(I18N_KEYS.FORGOT_PASSWORD)}
        </Button>
      )}
      <p className={joinClasses(classes.small, classes.muted)}>
        {registering ? (
          <>
            {tr(I18N_KEYS.ALREADY_HAVE_AN_ACCOUNT)}{" "}
            <Button variant="link" onClick={() => switchTo("login")}>
              {tr(I18N_KEYS.LOG_IN)}
            </Button>
          </>
        ) : auth.signupOpen ? (
          <>
            {tr(I18N_KEYS.NEW_HERE)}{" "}
            <Button variant="link" onClick={() => switchTo("register")}>
              {tr(I18N_KEYS.CREATE_ACCOUNT)}
            </Button>
          </>
        ) : (
          tr(I18N_KEYS.SIGN_CLOSED_ASK_OWNER)
        )}
      </p>
    </AuthCard>
  );
}

/** The page behind the emailed link (#reset-password/<token>): choose a new password, then log in. */
export function ResetPassword({ token, onDone }: { token: string; onDone: () => void }): JSX.Element {
  const [password, setPassword]: State<string> = useState("");
  const [repeat, setRepeat]: State<string> = useState("");
  const [error, setError]: State<string> = useState("");
  const [done, setDone]: State<boolean> = useState(false);
  const [busy, setBusy]: State<boolean> = useState(false);
  const submit: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== repeat) return setError(tr(I18N_KEYS.TWO_PASSWORDS_NOT_SAME));
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/reset", { json: { token, password } });
      setDone(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard
      title={tr(I18N_KEYS.CHOOSE_A_NEW_PASSWORD)}
      intro={tr(done ? I18N_KEYS.PASSWORD_CHANGED_LOG_NEW : I18N_KEYS.AT_LEAST_8_CHARACTERS)}
      onSubmit={submit}
    >
      {!done && (
        <>
          <label>
            {tr(I18N_KEYS.NEW_PASSWORD)}
            <input
              type="password"
              autoFocus
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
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
          <ErrorLine error={error} />
          <Button variant="primary" type="submit" disabled={busy || password.length < PASSWORD_MIN || !repeat}>
            {busy ? "…" : tr(I18N_KEYS.SAVE_THE_NEW_PASSWORD)}
          </Button>
        </>
      )}
      <Button variant={done ? "primary" : "link"} onClick={onDone}>
        {tr(I18N_KEYS.BACK_TO_LOG_IN)}
      </Button>
    </AuthCard>
  );
}
