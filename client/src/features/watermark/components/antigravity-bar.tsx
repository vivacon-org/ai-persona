import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Surface, Button, Badge } from "@/shared/components";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { AntigravityAccountStatus, AntigravityAuthMode } from "@/features/watermark/types";
import type { JSX } from "react";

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

/** Shows the Gemini API connection status and model count for Watermark removal. */
export function AntigravityBar({ account, busy, modeBusy, onRefresh, onOpenSettings }: Props): JSX.Element {
  const pending: boolean = modeBusy || Boolean(account?.authPending);
  const badgeClass: "failed" | "scheduled" | "published" =
    pending || !account ? "scheduled" : account.available ? "published" : "failed";
  const badgeText: string = modeBusy
    ? tr(I18N_KEYS.CHANGING_METHOD)
    : pending
      ? tr(I18N_KEYS.UPDATING)
      : !account
        ? tr(I18N_KEYS.CHECKING)
        : !account.supported
          ? tr(I18N_KEYS.UNAVAILABLE)
          : account.available
            ? tr(I18N_KEYS.API_KEY_CONNECTED)
            : tr(I18N_KEYS.API_KEY_REQUIRED);

  return (
    <Surface as="section" className={classes.wmAccount} aria-label={tr(I18N_KEYS.GEMINI)}>
      <div className={classes.row} style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.GEMINI)} API</h2>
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
        <Button type="button" onClick={onRefresh} disabled={busy || pending}>
          {tr(I18N_KEYS.REFRESH_MODELS)}
        </Button>
        <Button type="button" onClick={onOpenSettings}>
          {tr(I18N_KEYS.API_KEYS)}
        </Button>
      </div>
      {!pending && account?.blocked && (
        <p className={joinClasses(classes.small, classes.warnText)} style={{ margin: "6px 0 0" }}>
          {translateExternalText(account.blocked)}
        </p>
      )}
    </Surface>
  );
}
