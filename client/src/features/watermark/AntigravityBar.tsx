import { useState } from "react";
import type { AntigravityAccountStatus, AntigravityAuthMode } from "./types";

const pct = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const resetFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const GROUP_LABELS: Record<string, string> = { "Gemini Models": "Gemini", "Claude and GPT models": "Claude / GPT" };
const WIN_LABELS: Record<string, string> = { "Five Hour Limit Remaining": "5h", "Weekly Limit Remaining": "Weekly" };
const AUTH_METHODS: [AntigravityAuthMode, string][] = [["oauth", "OAuth"], ["api-key", "API key"]];

interface Props {
  account: AntigravityAccountStatus | null;
  busy: boolean;
  authBusy: boolean;
  modeBusy: boolean;
  onModeChange: (mode: AntigravityAuthMode) => void;
  onAuth: () => void;
  onSubmitCode: (code: string) => Promise<void>;
  onCancelAuth: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  notify: (msg: string, kind?: "ok" | "error") => void;
}

/** Shows the Antigravity authentication methods, Google sign-in, and OAuth quota windows. */
export function AntigravityBar({
  account, busy, authBusy, modeBusy, onModeChange, onAuth, onSubmitCode, onCancelAuth, onRefresh, onOpenSettings, notify,
}: Props) {
  const [code, setCode] = useState("");
  const mode: AntigravityAuthMode = account?.authMode ?? "oauth";
  const isOAuth = mode === "oauth";
  const pendingAuth = account?.authPending === "authenticate";
  const pending = authBusy || modeBusy || Boolean(account?.authPending);
  const authenticated = account?.authenticated === true;

  const badgeClass = pending || !account ? "scheduled" : account.available ? "published" : "failed";
  const badgeText = modeBusy
    ? "Changing method…"
    : pendingAuth
      ? "Signing in…"
      : pending
        ? "Updating…"
        : !account
          ? "Checking…"
          : !account.supported
            ? "Unavailable"
            : isOAuth
              ? (authenticated ? (account.available ? "OAuth connected" : "Models unavailable") : "Not signed in")
              : (account.available ? "API key connected" : "API key required");

  const groups = isOAuth ? (account?.quota?.groups ?? []) : [];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim() || authBusy) return;
    const trimmedCode = code.trim();
    setCode("");
    await onSubmitCode(trimmedCode);
  };

  const copyAuthUrl = async () => {
    if (!account?.authUrl) return;
    try {
      await navigator.clipboard.writeText(account.authUrl);
      notify("Sign-in URL copied");
    } catch {
      notify("Could not copy URL", "error");
    }
  };

  return (
    <section className="panel wm-account" aria-label="Antigravity connection">
      <div className="row" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>Antigravity</h2>
        <span className={"badge status-label " + badgeClass}>{badgeText}</span>
        {account?.available && (
          <span className="small muted">
            {account.models.length} model{account.models.length === 1 ? "" : "s"}
          </span>
        )}
        <span className="grow" />

        <fieldset className="wm-auth-methods" aria-label="Antigravity authentication method"
          disabled={busy || pending || account?.supported === false}>
          {AUTH_METHODS.map(([authMode, label]) => (
            <label key={authMode}>
              <input type="radio" name="antigravity-auth-mode" value={authMode} checked={mode === authMode}
                onChange={() => onModeChange(authMode)} />
              {label}
            </label>
          ))}
        </fieldset>

        <button type="button" onClick={onRefresh} disabled={busy || pending}>Refresh models</button>
        {isOAuth ? (
          pendingAuth ? (
            <button type="button" onClick={onCancelAuth} disabled={authBusy}>Cancel sign-in</button>
          ) : (
            <button
              type="button"
              className={authenticated ? "" : "primary"}
              onClick={onAuth}
              disabled={busy || pending || !account || !account.supported}
            >
              {authenticated ? "Sign out" : "Sign in with Google"}
            </button>
          )
        ) : (
          <button type="button" onClick={onOpenSettings}>API keys</button>
        )}
      </div>

      {isOAuth && pendingAuth && (
        <div className="wm-auth-box">
          {account?.authUrl ? (
            <>
              <div className="row" style={{ gap: 8 }}>
                <span className="small"><b>Step 1:</b> Sign in with your Google account in a new tab:</span>
                <a className="button primary" href={account.authUrl} target="_blank" rel="noopener noreferrer">
                  Open Google sign-in ↗
                </a>
                <button type="button" onClick={() => void copyAuthUrl()}>Copy link</button>
              </div>
              <form className="col" style={{ gap: 6 }} onSubmit={(event) => void submit(event)}>
                <label htmlFor="wm-oauth-code" style={{ marginTop: 2 }}>
                  <b>Step 2:</b> Paste the authorization code (or full callback URL) shown after Google sign-in:
                </label>
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <input
                    id="wm-oauth-code"
                    className="grow"
                    type="text"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="Paste authorization code or https://antigravity.google/oauth-callback?..."
                    disabled={authBusy}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" className="primary" disabled={authBusy || !code.trim()}>
                    {authBusy ? <><span className="spinner" /> Verifying…</> : "Complete sign-in"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="row small muted" style={{ gap: 8 }}>
              <span className="spinner" />
              <span>Preparing Google sign-in link…</span>
            </div>
          )}
        </div>
      )}

      {groups.length > 0 && (
        <div className="wm-quota-row">
          {groups.map((group) => (
            <div key={group.name} className="wm-quota-group">
              <span className="small muted">{GROUP_LABELS[group.name] ?? group.name}</span>
              <div className="row" style={{ gap: 6 }}>
                {group.windows.map((quotaWindow) => {
                  const hasRemaining = typeof quotaWindow.remaining === "number" && Number.isFinite(quotaWindow.remaining);
                  const tooltip = hasRemaining && quotaWindow.resetsAt
                    ? `${quotaWindow.name} · Resets ${resetFmt.format(new Date(quotaWindow.resetsAt))}`
                    : quotaWindow.name;
                  return (
                    <span key={quotaWindow.name} className="badge light" title={tooltip}>
                      {WIN_LABELS[quotaWindow.name] ?? quotaWindow.name}: <b>{hasRemaining ? pct.format(quotaWindow.remaining! / 100) : "–"}</b>
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {account?.authError && <p className="error" style={{ margin: "6px 0 0" }}>{account.authError}</p>}
      {!pending && account?.blocked && <p className="small warn-text" style={{ margin: "6px 0 0" }}>{account.blocked}</p>}
    </section>
  );
}
