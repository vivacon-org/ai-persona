import { useState, type JSX } from "react";
import classes from "@/features/settings/styles/classes";
import type { BrowserLink } from "@/features/settings/types";
import { Badge, Button, ButtonLink } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { copy, errorMessage } from "@/shared/utils";

/** Built with the client (scripts/extension.mjs). */
const EXTENSION_FILE = "/browser-extension.zip";

function LinkState({ browser }: { browser: BrowserLink }): JSX.Element {
  const [tone, text]: ["failed" | "published" | "neutral", string] = browser.paused
    ? ["failed", tr(I18N_KEYS.BROWSER_PAUSED, { value1: browser.paused })]
    : browser.extension
      ? ["published", tr(I18N_KEYS.READY_FOR_JOBS)]
      : ["neutral", tr(browser.connected ? I18N_KEYS.BROWSER_NO_TAB : I18N_KEYS.WAITING_FOR_THE_EXTENSION)];
  return (
    <div className={classes.row}>
      <Badge tone={tone} status>
        {text}
      </Badge>
      <span className={joinClasses(classes.small, classes.muted)}>
        {tr(I18N_KEYS.BROWSER_JOBS_USED, { value1: browser.usedToday, value2: browser.dailyLimit })}
      </span>
    </div>
  );
}

/** A service without an API: the user's own Chrome does the work, through an extension that is connected with a code. */
export function BrowserLinkRow({
  browser,
  busy,
  onConnect,
  notify,
}: {
  browser: BrowserLink;
  busy: boolean;
  /** Makes a new code; null when it failed. */
  onConnect: () => Promise<string | null>;
  notify: (message: string, kind?: "ok" | "error") => void;
}): JSX.Element {
  const [code, setCode]: State<string | null> = useState<string | null>(null);
  const connect: () => Promise<void> = async () => {
    if (browser.linked && !confirm(tr(I18N_KEYS.BROWSER_CODE_REPLACE))) return;
    setCode(await onConnect());
  };
  return (
    <>
      {browser.linked && <LinkState browser={browser} />}
      <p className={classes.small}>{tr(I18N_KEYS.BROWSER_LINK_EXPLAINED)}</p>
      {!browser.connected && (
        <ol className={classes.small}>
          <li>{tr(I18N_KEYS.BROWSER_STEP_INSTALL)}</li>
          <li>{tr(I18N_KEYS.BROWSER_STEP_CODE)}</li>
          <li>{tr(I18N_KEYS.BROWSER_STEP_TEACH)}</li>
        </ol>
      )}
      <div className={classes.row}>
        <ButtonLink href={EXTENSION_FILE} download>
          {tr(I18N_KEYS.DOWNLOAD_THE_EXTENSION)}
        </ButtonLink>
        <Button variant={browser.linked ? "default" : "primary"} disabled={busy} onClick={() => void connect()}>
          {tr(browser.linked ? I18N_KEYS.MAKE_A_NEW_CODE : I18N_KEYS.CONNECT_YOUR_BROWSER)}
        </Button>
      </div>
      {code && browser.linked && (
        <>
          <p className={classes.small}>{tr(I18N_KEYS.BROWSER_CODE_ONCE)}</p>
          <code className={classes.secretText}>{code}</code>
          <div className={classes.row}>
            <Button
              onClick={() =>
                void copy(code).then(
                  () => notify(tr(I18N_KEYS.COPIED)),
                  (reason: unknown) => notify(errorMessage(reason), "error"),
                )
              }
            >
              {tr(I18N_KEYS.COPY)}
            </Button>
          </div>
        </>
      )}
    </>
  );
}
