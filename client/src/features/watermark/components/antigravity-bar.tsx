import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Surface, ButtonLink, Button, Badge, Spinner } from "@/shared/components";
import { type TranslationKey, I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useState } from "react";
import type { AntigravityAccountStatus, AntigravityAuthMode, AntigravityQuotaGroup } from "../types";

const GROUP_LABELS: Partial<Record<string, TranslationKey>> = {
  "Gemini Models": I18N_KEYS.GEMINI,
  "Claude and GPT models": I18N_KEYS.CLAUDE_GPT,
};
const WIN_LABELS: Partial<Record<string, TranslationKey>> = {
  "Five Hour Limit Remaining": I18N_KEYS.NUMBER_5H,
  "Weekly Limit Remaining": I18N_KEYS.WEEKLY,
};
const AUTH_METHODS: [AntigravityAuthMode, TranslationKey][] = [
  ["oauth", I18N_KEYS.OAUTH],
  ["api-key", I18N_KEYS.API_KEY],
];

function quotaLabel(name: string, keys: Partial<Record<string, TranslationKey>>): string {
  const key: TranslationKey | undefined = Object.hasOwn(keys, name) ? keys[name] : undefined;
  return key ? tr(key) : translateExternalText(name);
}

type Props = {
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
};

/** Shows the Antigravity authentication methods, Google sign-in, and OAuth quota windows. */
export function AntigravityBar({
  account,
  busy,
  authBusy,
  modeBusy,
  onModeChange,
  onAuth,
  onSubmitCode,
  onCancelAuth,
  onRefresh,
  onOpenSettings,
  notify,
}: Props) {
  const [code, setCode]: State<string> = useState("");
  const mode: AntigravityAuthMode = account?.authMode ?? "oauth";
  const isOAuth: boolean = mode === "oauth";
  const pendingAuth: boolean = account?.authPending === "authenticate";
  const pending: boolean = authBusy || modeBusy || Boolean(account?.authPending);
  const authenticated: boolean = account?.authenticated === true;

  const badgeClass: "failed" | "scheduled" | "published" =
    pending || !account ? "scheduled" : account.available ? "published" : "failed";
  const pct: Intl.NumberFormat = new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 1 });
  const resetFmt: Intl.DateTimeFormat = new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" });
  const badgeText: string = modeBusy
    ? tr(I18N_KEYS.CHANGING_METHOD)
    : pendingAuth
      ? tr(I18N_KEYS.SIGNING_IN)
      : pending
        ? tr(I18N_KEYS.UPDATING)
        : !account
          ? tr(I18N_KEYS.CHECKING)
          : !account.supported
            ? tr(I18N_KEYS.UNAVAILABLE)
            : isOAuth
              ? authenticated
                ? account.available
                  ? tr(I18N_KEYS.OAUTH_CONNECTED)
                  : tr(I18N_KEYS.MODELS_UNAVAILABLE)
                : tr(I18N_KEYS.NOT_SIGNED_IN)
              : account.available
                ? tr(I18N_KEYS.API_KEY_CONNECTED)
                : tr(I18N_KEYS.API_KEY_REQUIRED);

  const groups: AntigravityQuotaGroup[] = isOAuth ? (account?.quota?.groups ?? []) : [];

  const submit: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim() || authBusy) return;
    const trimmedCode: string = code.trim();
    setCode("");
    await onSubmitCode(trimmedCode);
  };

  const copyAuthUrl: () => Promise<void> = async () => {
    if (!account?.authUrl) return;
    try {
      await navigator.clipboard.writeText(account.authUrl);
      notify(tr(I18N_KEYS.SIGN_IN_URL_COPIED));
    } catch {
      notify(tr(I18N_KEYS.COULD_NOT_COPY_URL), "error");
    }
  };

  return (
    <Surface as="section" className={classes.wmAccount} aria-label={tr(I18N_KEYS.ANTIGRAVITY_CONNECTION)}>
      <div className={classes.row} style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.ANTIGRAVITY)}</h2>
        <Badge tone={badgeClass} status>
          {badgeText}
        </Badge>
        {account?.available && (
          <span className={joinClasses(classes.small, classes.muted)}>
            {tr(account.models.length === 1 ? I18N_KEYS.VALUE1_MODEL : I18N_KEYS.VALUE1_MODELS, {
              value1: account.models.length,
            })}
          </span>
        )}
        <span className={classes.grow} />

        <fieldset
          className={classes.wmAuthMethods}
          aria-label={tr(I18N_KEYS.ANTIGRAVITY_AUTHENTICATION_METHOD)}
          disabled={busy || pending || account?.supported === false}
        >
          {AUTH_METHODS.map(([authMode, label]) => (
            <label key={authMode}>
              <input
                type="radio"
                name="antigravity-auth-mode"
                value={authMode}
                checked={mode === authMode}
                onChange={() => onModeChange(authMode)}
              />
              {tr(label)}
            </label>
          ))}
        </fieldset>

        <Button type="button" onClick={onRefresh} disabled={busy || pending}>
          {tr(I18N_KEYS.REFRESH_MODELS)}
        </Button>
        {isOAuth ? (
          pendingAuth ? (
            <Button type="button" onClick={onCancelAuth} disabled={authBusy}>
              {tr(I18N_KEYS.CANCEL_SIGN_IN)}
            </Button>
          ) : (
            <Button
              type="button"
              className={authenticated ? "" : classes.primary}
              onClick={onAuth}
              disabled={busy || pending || !account || !account.supported}
            >
              {authenticated ? tr(I18N_KEYS.SIGN_OUT) : tr(I18N_KEYS.SIGN_IN_WITH_GOOGLE)}
            </Button>
          )
        ) : (
          <Button type="button" onClick={onOpenSettings}>
            {tr(I18N_KEYS.API_KEYS)}
          </Button>
        )}
      </div>

      {isOAuth && pendingAuth && (
        <div className={classes.wmAuthBox}>
          {account?.authUrl ? (
            <>
              <div className={classes.row} style={{ gap: 8 }}>
                <span className={classes.small}>
                  <b>{tr(I18N_KEYS.STEP_1)}</b> {tr(I18N_KEYS.SIGN_GOOGLE_ACCOUNT_NEW)}
                </span>
                <ButtonLink primary href={account.authUrl} target="_blank" rel="noopener noreferrer">
                  {tr(I18N_KEYS.OPEN_GOOGLE_SIGN_IN)}
                </ButtonLink>
                <Button type="button" onClick={() => void copyAuthUrl()}>
                  {tr(I18N_KEYS.COPY_LINK)}
                </Button>
              </div>
              <form className={classes.col} style={{ gap: 6 }} onSubmit={(event) => void submit(event)}>
                <label htmlFor="wm-oauth-code" style={{ marginTop: 2 }}>
                  <b>{tr(I18N_KEYS.STEP_2)}</b> {tr(I18N_KEYS.PASTE_AUTHORIZATION_CODE_FULL)}
                </label>
                <div className={classes.row} style={{ flexWrap: "nowrap" }}>
                  <input
                    id="wm-oauth-code"
                    className={classes.grow}
                    type="text"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder={tr(I18N_KEYS.PASTE_AUTHORIZATION_CODE_HTTPS)}
                    disabled={authBusy}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <Button type="submit" variant="primary" disabled={authBusy || !code.trim()}>
                    {authBusy ? (
                      <>
                        <Spinner /> {tr(I18N_KEYS.VERIFYING)}
                      </>
                    ) : (
                      tr(I18N_KEYS.COMPLETE_SIGN_IN)
                    )}
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <div className={joinClasses(classes.row, classes.small, classes.muted)} style={{ gap: 8 }}>
              <Spinner />
              <span>{tr(I18N_KEYS.PREPARING_GOOGLE_SIGN_LINK)}</span>
            </div>
          )}
        </div>
      )}

      {groups.length > 0 && (
        <div className={classes.wmQuotaRow}>
          {groups.map((group) => (
            <div key={group.name} className={classes.wmQuotaGroup}>
              <span className={joinClasses(classes.small, classes.muted)}>{quotaLabel(group.name, GROUP_LABELS)}</span>
              <div className={classes.row} style={{ gap: 6 }}>
                {group.windows.map((quotaWindow) => {
                  const hasRemaining: boolean =
                    typeof quotaWindow.remaining === "number" && Number.isFinite(quotaWindow.remaining);
                  const tooltip: string =
                    hasRemaining && quotaWindow.resetsAt
                      ? tr(I18N_KEYS.VALUE1_RESETS_VALUE2, {
                          value1: translateExternalText(quotaWindow.name),
                          value2: resetFmt.format(new Date(quotaWindow.resetsAt)),
                        })
                      : translateExternalText(quotaWindow.name);
                  return (
                    <Badge key={quotaWindow.name} tone="light" title={tooltip}>
                      {quotaLabel(quotaWindow.name, WIN_LABELS)}:{" "}
                      <b>{hasRemaining ? pct.format(quotaWindow.remaining! / 100) : "–"}</b>
                    </Badge>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {account?.authError && (
        <p className={classes.error} style={{ margin: "6px 0 0" }}>
          {translateExternalText(account.authError)}
        </p>
      )}
      {!pending && account?.blocked && (
        <p className={joinClasses(classes.small, classes.warnText)} style={{ margin: "6px 0 0" }}>
          {translateExternalText(account.blocked)}
        </p>
      )}
    </Surface>
  );
}
