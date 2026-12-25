import type { JSX } from "react";
import classes from "@/features/settings/styles/classes";
import type { Integration, SocialConnection } from "@/features/settings/types";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText, type TranslationKey } from "@/shared/i18n";
import type { State, KeyInfo, LimitItem, TabProps } from "@/shared/types";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api, personaToName } from "@/shared/api";
import { useApiView, useBusy } from "@/shared/hooks";
import { Badge, LimitRow, Panel, Button, SelectField, Surface } from "@/shared/components";
import { awaitConnection, limitItems, openConnectionWindow } from "@/shared/utils";
import { BrowserLinkRow } from "./browser-link-row";

const INTEGRATIONS_URL: string = "/api/integrations";
const CONNECTIONS_URL: string = "/api/connections";
const KEYS_URL: string = "/api/keys";
const BROWSER_URL: string = "/api/browser";
type TestResult = { ok: boolean; message: string };

/** A social account linked through OAuth with the server's app: who is linked, Connect / Reconnect, Disconnect. */
function ConnectionRow({
  connection,
  busy,
  onConnect,
  onDisconnect,
}: {
  connection: SocialConnection;
  busy: string | null;
  onConnect: (provider: string) => void;
  onDisconnect: (provider: string) => void;
}) {
  // Not offered yet: the operator sees the callback URL to register, everyone else a plain notice.
  if (!connection.configured && !connection.canRemove)
    return (
      <span className={joinClasses(classes.small, classes.muted)}>
        {connection.callbackUrl
          ? `${tr(I18N_KEYS.NOT_SET_SERVER_YET)} ${connection.callbackUrl}`
          : tr(I18N_KEYS.CONNECTION_NOT_AVAILABLE_YET)}
      </span>
    );
  return (
    <div className={classes.row}>
      {connection.account && <b>{connection.account.name}</b>}
      {connection.error && (
        <Badge tone="failed" status>
          {translateExternalText(connection.error)}
        </Badge>
      )}
      <span className={classes.grow} />
      {connection.configured && (
        <Button disabled={!!busy} onClick={() => onConnect(connection.provider)}>
          {tr(connection.account ? I18N_KEYS.SOCIAL_RECONNECT : I18N_KEYS.SOCIAL_CONNECT)}
        </Button>
      )}
      {connection.canRemove && (
        <Button variant="danger" disabled={!!busy} onClick={() => onDisconnect(connection.provider)}>
          {tr(I18N_KEYS.DISCONNECT)}
        </Button>
      )}
    </div>
  );
}

/** The callback's redirect outcomes (server: social-routes.ts). */
const CONNECTION_OUTCOMES: Record<string, TranslationKey> = {
  linked: I18N_KEYS.SOCIAL_ACCOUNT_LINKED,
  denied: I18N_KEYS.SOCIAL_ACCESS_NOT_GRANTED,
  failed: I18N_KEYS.SOCIAL_LINK_FAILED,
  expired: I18N_KEYS.SOCIAL_SIGN_IN_EXPIRED,
};

/** One key: what is set (a hint only), a field to paste a new value, and Remove. */
function KeyRow({
  keyInfo,
  busy,
  onSave,
  onRemove,
}: {
  keyInfo: KeyInfo;
  busy: string | null;
  onSave: (name: string, value: string) => Promise<boolean>;
  onRemove: (name: string) => void;
}) {
  const [value, setValue]: State<string> = useState("");
  const save: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await onSave(keyInfo.name, value.trim())) setValue("");
  };
  return (
    <form className={classes.keyEdit} onSubmit={save}>
      <div className={classes.keyLabel}>
        <b>{translateExternalText(keyInfo.label)}</b>
        <Badge tone={keyInfo.set ? "published" : "neutral"} status>
          {keyInfo.set ? tr(I18N_KEYS.SET) : tr(I18N_KEYS.NOT_SET)}
        </Badge>
        {keyInfo.hint && <span className={joinClasses(classes.small, classes.muted)}>{keyInfo.hint}</span>}
      </div>
      <div className={classes.keyEditField}>
        <input
          type={keyInfo.secret ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          aria-label={keyInfo.name}
          placeholder={tr(I18N_KEYS.PASTE_A_NEW_VALUE)}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" disabled={!!busy || !value.trim()}>
          {busy === "s" + keyInfo.name ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.SAVE)}
        </Button>
        {keyInfo.set && (
          <Button variant="danger" disabled={!!busy} onClick={() => onRemove(keyInfo.name)}>
            {tr(I18N_KEYS.REMOVE)}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * Every integration the server offers (its plugins), generated from GET /api/integrations: an on/off switch, the
 * Connect button for OAuth, the keys to paste (stored encrypted, shown as a hint only), Test, and Disconnect.
 * The usage limits a connected plugin reports are shown next to its keys.
 */
export function IntegrationsPanel({
  notify,
  active,
  status,
  refresh,
}: Pick<TabProps, "notify" | "active" | "status" | "refresh">): JSX.Element {
  const integrations: ReturnType<typeof useApiView<Integration[]>> = useApiView(INTEGRATIONS_URL, active, notify);
  const limits: LimitItem[] = status ? limitItems(status) : [];
  const [tests, setTests]: State<Record<string, TestResult | undefined>> = useState<
    Record<string, TestResult | undefined>
  >({});
  /** Cards opened or closed by hand; one that needs attention starts open. */
  const [opened, setOpened]: State<Record<string, boolean | undefined>> = useState<Record<string, boolean | undefined>>(
    {},
  );
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const act: (key: string, action: () => Promise<void>) => Promise<void> = (key, action) =>
    run(
      key,
      async () => {
        await action();
        setTests({});
        await integrations.refetch();
        refresh(); // what the app can do now
      },
      (message) => notify(message, "error"),
    );

  const sayOutcome: (outcome: string) => void = (outcome) => {
    const message: TranslationKey | undefined = CONNECTION_OUTCOMES[outcome];
    if (message) notify(tr(message), outcome === "linked" ? "ok" : "error");
  };
  /** Ends the wait for an open sign-in window. */
  const stopWaiting: RefObject<(() => void) | null> = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWaiting.current?.(), []);

  // Back from a consent page that opened in this tab (/?connection=<outcome>#setup), because popups are blocked: say how
  // it went, then tidy the address.
  useEffect(() => {
    const url: URL = new URL(window.location.href);
    const outcome: string | null = url.searchParams.get("connection");
    if (!outcome) return;
    sayOutcome(outcome);
    url.searchParams.delete("connection");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  const setEnabled: (id: string, enabled: boolean) => void = (id, enabled) =>
    void act("e" + id, async () => {
      await api(`${INTEGRATIONS_URL}/${id}`, { method: "PUT", json: { enabled } });
      notify(tr(enabled ? I18N_KEYS.INTEGRATION_TURNED_ON : I18N_KEYS.INTEGRATION_TURNED_OFF));
    });
  /** The provider's sign-in runs in its own window, so this page stays as it is. */
  const connect: (provider: string) => void = (provider) => {
    const signIn: Window | null = openConnectionWindow(tr(I18N_KEYS.OPENING_SIGN_IN_PAGE));
    void run(
      "c" + provider,
      async () => {
        const result: { url: string } = await api(`${CONNECTIONS_URL}/${provider}/start`, { method: "POST" });
        if (!signIn) {
          window.location.assign(result.url);
          return;
        }
        stopWaiting.current?.();
        stopWaiting.current = awaitConnection((outcome) => {
          sayOutcome(outcome);
          setTests({});
          void integrations.refetch();
          refresh();
        });
        signIn.location.replace(result.url);
        notify(tr(I18N_KEYS.CONTINUE_IN_OPENED_WINDOW));
      },
      (message) => {
        signIn?.close();
        notify(message, "error");
      },
    );
  };
  const unlink: (provider: string) => void = (provider) => {
    if (!confirm(tr(I18N_KEYS.DISCONNECT_THIS_ACCOUNT))) return;
    void act("d" + provider, async () => {
      await api(`${CONNECTIONS_URL}/${provider}`, { method: "DELETE" });
      notify(tr(I18N_KEYS.DISCONNECTED));
    });
  };
  const disconnectAll: (id: string) => void = (id) => {
    if (!confirm(tr(I18N_KEYS.DELETE_INTEGRATION_S_KEYS))) return;
    void act("x" + id, async () => {
      await api(`${INTEGRATIONS_URL}/${id}/connection`, { method: "DELETE" });
      notify(tr(I18N_KEYS.DISCONNECTED));
    });
  };
  const chooseAccount: (provider: string, accountId: string) => void = (provider, accountId) =>
    void act("account", async () => {
      await api(`${CONNECTIONS_URL}/${provider}/account`, { method: "PUT", json: { accountId } });
    });
  const saveKey: (name: string, value: string) => Promise<boolean> = async (name, value) => {
    let saved: boolean = false;
    await act("s" + name, async () => {
      await api<KeyInfo[]>(`${KEYS_URL}/${encodeURIComponent(name)}`, { method: "PUT", json: { value } });
      notify(tr(I18N_KEYS.KEY_SAVED));
      saved = true;
    });
    return saved;
  };
  const removeKey: (name: string) => void = (name) => {
    if (!confirm(tr(I18N_KEYS.REMOVE_THIS_KEY))) return;
    void act("r" + name, async () => {
      await api<KeyInfo[]>(`${KEYS_URL}/${encodeURIComponent(name)}`, { method: "DELETE" });
      notify(tr(I18N_KEYS.KEY_REMOVED));
    });
  };
  /** The code has the address this page was opened with: the server behind a proxy may not know it. */
  const linkBrowser: (id: string) => Promise<string | null> = async (id) => {
    let code: string | null = null;
    await act("b" + id, async () => {
      const { key }: { key: string } = await api<{ key: string }>(`${BROWSER_URL}/key`, { method: "POST" });
      code = `${window.location.origin}${BROWSER_URL}#${key}`;
    });
    return code;
  };
  const test: (id: string) => Promise<void> = (id) =>
    run(
      "t" + id,
      async () => {
        setTests((prev) => ({ ...prev, [id]: undefined }));
        const result: TestResult = await api<TestResult>(`${INTEGRATIONS_URL}/${id}/test`, { method: "POST" });
        setTests((prev) => ({ ...prev, [id]: result }));
        // The extension connects on its own, so the page may not know yet.
        if (integrations.data?.find((integration) => integration.id === id)?.browser) {
          await integrations.refetch();
          refresh();
        }
      },
      (message) => notify(message, "error"),
    );

  return (
    <Panel title={tr(I18N_KEYS.INTEGRATIONS)}>
      <p className={joinClasses(classes.muted, classes.small)}>
        {tr(I18N_KEYS.TURN_SERVICES_USE_SERVICE)} {tr(I18N_KEYS.KEYS_STORED_ENCRYPTED_USED)}
      </p>
      <div className={classes.col} style={{ gap: 14, marginTop: 12 }}>
        {(integrations.data ?? []).map((integration) => {
          const { id, connection, browser } = integration;
          const testResult: TestResult | undefined = tests[id];
          const usage: LimitItem[] = limits.filter((item) => item.service === id);
          const hasSomething: boolean =
            integration.keys.some((key) => key.set) || !!connection?.canRemove || !!browser?.linked;
          const connected: boolean =
            status?.services.some((service) => service.id === id && service.connected) ?? false;
          const trouble: boolean =
            !!connection?.error || !!browser?.paused || usage.some((item) => item.level === "bad");
          const isOpen: boolean = integration.enabled && (opened[id] ?? trouble);
          return (
            <Surface key={id} className={classes.integration}>
              <div className={classes.integrationHead}>
                <div className={classes.grow}>
                  <div className={classes.row}>
                    <h3>{translateExternalText(integration.name)}</h3>
                    {!integration.enabled ? (
                      <Badge tone="neutral" status>
                        {tr(I18N_KEYS.OFF)}
                      </Badge>
                    ) : trouble ? (
                      <Badge tone="failed" status>
                        {tr(I18N_KEYS.NEEDS_ATTENTION)}
                      </Badge>
                    ) : (
                      <Badge tone={connected ? "published" : "neutral"} status>
                        {tr(connected ? I18N_KEYS.CONNECTED : I18N_KEYS.NOT_CONNECTED)}
                      </Badge>
                    )}
                  </div>
                  <p className={joinClasses(classes.small, classes.muted)}>
                    {translateExternalText(integration.description)}
                    {personaToName() && integration.keys.some((key) => key.shared) && (
                      <> {tr(I18N_KEYS.USED_ALL_PERSONAS)}</>
                    )}
                  </p>
                </div>
                {integration.enabled && (
                  <Button
                    variant={connected || trouble ? "default" : "primary"}
                    aria-expanded={isOpen}
                    aria-controls={"integration-" + id}
                    aria-label={`${tr(connected ? I18N_KEYS.MANAGE : I18N_KEYS.SET_UP)}: ${integration.name}`}
                    onClick={() => setOpened((current) => ({ ...current, [id]: !isOpen }))}
                  >
                    {tr(isOpen ? I18N_KEYS.CLOSE : connected ? I18N_KEYS.MANAGE : I18N_KEYS.SET_UP)}
                  </Button>
                )}
                <input
                  type="checkbox"
                  role="switch"
                  className={classes.switch}
                  aria-label={`${integration.name}: ${tr(I18N_KEYS.INTEGRATION_ON)}`}
                  checked={integration.enabled}
                  disabled={!!busy}
                  onChange={(event) => setEnabled(id, event.target.checked)}
                />
              </div>
              <div id={"integration-" + id} className={classes.integrationBody} hidden={!isOpen}>
                {usage.length > 0 && (
                  <div className={classes.limitList}>
                    {usage.map((item) => (
                      <LimitRow key={item.name} item={item} detailed />
                    ))}
                  </div>
                )}
                {connection && (
                  <>
                    <ConnectionRow connection={connection} busy={busy} onConnect={connect} onDisconnect={unlink} />
                    {connection.account && connection.choices && connection.choices.length > 1 && (
                      <SelectField
                        label={tr(I18N_KEYS.ACCOUNT_TO_USE)}
                        value={connection.account.id}
                        disabled={!!busy}
                        onChange={(accountId) => chooseAccount(connection.provider, accountId)}
                        options={connection.choices.map((choice) => ({ value: choice.id, label: choice.name }))}
                      />
                    )}
                    {integration.connectHint && (connection.configured || connection.canRemove) && (
                      <span className={joinClasses(classes.small, classes.muted)}>
                        {translateExternalText(integration.connectHint)}
                      </span>
                    )}
                  </>
                )}
                {browser && (
                  <BrowserLinkRow browser={browser} busy={!!busy} onConnect={() => linkBrowser(id)} notify={notify} />
                )}
                {integration.webhook && (
                  <span className={joinClasses(classes.small, classes.muted)}>
                    {tr(integration.webhook.ready ? I18N_KEYS.INSTANT_COMMENTS_ON : I18N_KEYS.INSTANT_COMMENTS_OFF)}{" "}
                    <code>{integration.webhook.callbackUrl}</code>
                  </span>
                )}
                {integration.keys.length > 0 && (
                  <div className={classes.keyList}>
                    {integration.keys.map((keyInfo) => (
                      <KeyRow key={keyInfo.name} keyInfo={keyInfo} busy={busy} onSave={saveKey} onRemove={removeKey} />
                    ))}
                  </div>
                )}
                <div className={classes.row}>
                  <Button disabled={!!busy} onClick={() => test(id)}>
                    {busy === "t" + id ? tr(I18N_KEYS.TESTING) : tr(I18N_KEYS.TEST)}
                  </Button>
                  {testResult && (
                    <span className={joinClasses(classes.small, testResult.ok ? classes.okText : classes.errorText)}>
                      {testResult.ok ? "✓ " : "✕ "}
                      {translateExternalText(testResult.message)}
                    </span>
                  )}
                  {integration.docsUrl && (
                    <a className={classes.small} href={integration.docsUrl} target="_blank" rel="noreferrer">
                      {tr(I18N_KEYS.DOCS)}
                    </a>
                  )}
                  <span className={classes.grow} />
                  {hasSomething && (
                    <Button variant="danger-quiet" disabled={!!busy} onClick={() => disconnectAll(id)}>
                      {tr(I18N_KEYS.DISCONNECT_AND_DELETE_KEYS)}
                    </Button>
                  )}
                </div>
              </div>
            </Surface>
          );
        })}
      </div>
    </Panel>
  );
}
