import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { useEffect, useState, type JSX } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { TwoFactorSetup, TwoFactorStatus } from "@/features/settings/types";
import { request } from "@/shared/api";
import { Badge, Button } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { JsonValue, State, TabProps } from "@/shared/types";
import { copy, errorMessage } from "@/shared/utils";

const PATH = "/api/auth/two-factor";

type Step =
  | { name: "overview" }
  | { name: "password" }
  | { name: "scan"; setup: TwoFactorSetup }
  | { name: "codes"; codes: string[] }
  | { name: "disable" }
  | { name: "renew" };

const OVERVIEW: Step = { name: "overview" };

/** Turns two-factor login on (password, QR code, first code, recovery codes) and off. */
export function TwoFactorSettings({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element | null {
  const [status, setStatus]: State<TwoFactorStatus | null> = useState<TwoFactorStatus | null>(null);
  const [step, setStep]: State<Step> = useState<Step>(OVERVIEW);
  const [password, setPassword]: State<string> = useState("");
  const [code, setCode]: State<string> = useState("");
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();

  // request, not api: secrets and codes must not stay in the query cache.
  const load = async (): Promise<void> => setStatus(await request<TwoFactorStatus>(PATH));
  useEffect(() => {
    if (active) load().catch((caught: unknown) => notify(errorMessage(caught), "error"));
  }, [active]);

  const show = (next: Step): void => {
    setPassword("");
    setCode("");
    setStep(next);
  };
  const send = <T,>(path: string, json: JsonValue, then: (answer: T) => void): void =>
    void run(
      "two-factor",
      async () => {
        then(await request<T>(PATH + path, { json }));
        await load();
      },
      (message) => {
        setCode("");
        notify(message, "error");
      },
    );
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (step.name === "password")
      send<TwoFactorSetup>("/setup", { password }, (setup) => show({ name: "scan", setup }));
    if (step.name === "scan") send("/enable", { code }, showCodes);
    if (step.name === "renew") send("/recovery-codes", { password, code }, showCodes);
    if (step.name === "disable")
      send("/disable", { password, code }, () => {
        show(OVERVIEW);
        notify(tr(I18N_KEYS.TWO_FACTOR_NOW_OFF));
      });
  };
  const showCodes = ({ recoveryCodes }: { recoveryCodes: string[] }): void =>
    show({ name: "codes", codes: recoveryCodes });

  if (!status) return null;
  const asksPassword: boolean = step.name === "password" || step.name === "disable" || step.name === "renew";
  const asksCode: boolean = step.name === "scan" || step.name === "disable" || step.name === "renew";
  return (
    <form className={classes.accountForm} onSubmit={submit}>
      <div className={classes.row}>
        <h3 style={{ margin: 0 }}>{tr(I18N_KEYS.TWO_FACTOR_LOGIN)}</h3>
        <Badge tone={status.enabled ? "published" : "neutral"}>
          {tr(status.enabled ? I18N_KEYS.INTEGRATION_ON : I18N_KEYS.TWO_FACTOR_IS_OFF)}
        </Badge>
      </div>
      {step.name === "overview" && (
        <>
          <span className={joinClasses(classes.small, classes.muted)}>
            {status.enabled
              ? tr(I18N_KEYS.RECOVERY_CODES_LEFT, { value1: status.recoveryCodesLeft })
              : tr(I18N_KEYS.TWO_FACTOR_EXPLAINED)}
          </span>
          <div className={classes.row}>
            {status.enabled ? (
              <>
                <Button onClick={() => show({ name: "renew" })}>{tr(I18N_KEYS.NEW_RECOVERY_CODES)}</Button>
                <Button variant="danger" onClick={() => show({ name: "disable" })}>
                  {tr(I18N_KEYS.TURN_OFF_TWO_FACTOR)}
                </Button>
              </>
            ) : (
              <Button onClick={() => show({ name: "password" })}>{tr(I18N_KEYS.TURN_ON_TWO_FACTOR)}</Button>
            )}
          </div>
        </>
      )}
      {step.name === "scan" && (
        <>
          <span className={classes.small}>{tr(I18N_KEYS.SCAN_WITH_AUTHENTICATOR)}</span>
          <QRCodeSVG value={step.setup.uri} size={184} marginSize={3} title={tr(I18N_KEYS.TWO_FACTOR_QR_CODE)} />
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.TYPE_KEY_INSTEAD)}</span>
          <code className={classes.secretText}>{step.setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
        </>
      )}
      {asksPassword && (
        <label>
          {tr(I18N_KEYS.CURRENT_PASSWORD)}
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
      )}
      {asksCode && (
        <label>
          {tr(step.name === "scan" ? I18N_KEYS.CODE_FROM_APP : I18N_KEYS.CODE_OR_RECOVERY_CODE)}
          <input
            autoComplete="one-time-code"
            inputMode={step.name === "scan" ? "numeric" : "text"}
            maxLength={40}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
      )}
      {step.name === "codes" && (
        <>
          <span className={classes.small}>{tr(I18N_KEYS.SAVE_RECOVERY_CODES)}</span>
          <code className={classes.secretText}>{step.codes.join("\n")}</code>
          <div className={classes.row}>
            <Button
              onClick={() =>
                copy(step.codes.join("\n")).then(
                  () => notify(tr(I18N_KEYS.COPIED)),
                  (caught: unknown) => notify(errorMessage(caught), "error"),
                )
              }
            >
              {tr(I18N_KEYS.COPY)}
            </Button>
            <Button variant="primary" onClick={() => show(OVERVIEW)}>
              {tr(I18N_KEYS.SAVED_MY_CODES)}
            </Button>
          </div>
        </>
      )}
      {(asksPassword || asksCode) && (
        <div className={classes.row}>
          <Button
            type="submit"
            variant={step.name === "disable" ? "danger" : "primary"}
            disabled={Boolean(busy) || (asksPassword && !password) || (asksCode && !code.trim())}
          >
            {tr(step.name === "disable" ? I18N_KEYS.TURN_OFF_TWO_FACTOR : I18N_KEYS.CONTINUE)}
          </Button>
          <Button disabled={Boolean(busy)} onClick={() => show(OVERVIEW)}>
            {tr(I18N_KEYS.CANCEL)}
          </Button>
        </div>
      )}
    </form>
  );
}
