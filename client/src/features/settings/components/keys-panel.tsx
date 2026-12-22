import type { ReactNode, JSX } from "react";
import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText, type TranslationKey } from "@/shared/i18n";
import type { State, KeyInfo, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useApiView, useBusy } from "@/shared/hooks";
import { Badge, Panel, Button, SelectField, Surface } from "@/shared/components";

const CONNECTIONS_URL: string = "/api/connections";
const KEYS_URL: string = "/api/keys";
const KEY_TEST_URL: string = KEYS_URL + "/test/";
type Provider = "tiktok" | "youtube" | "meta";
type Connection = {
  provider: Provider;
  configured: boolean;
  canRemove: boolean;
  account: { id: string; name: string } | null;
  pages?: { id: string; name: string }[];
  callbackUrl: string | null;
  error: string | null;
};

/** A social account linked through OAuth with the server's app: who is linked, Connect / Reconnect, Disconnect. */
function ConnectionRow({
  connection,
  busy,
  onConnect,
  onDisconnect,
}: {
  connection: Connection;
  busy: string | null;
  onConnect: (provider: Provider) => void;
  onDisconnect: (provider: Provider) => void;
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

type KeyGroup = "meta" | "youtube" | "tiktok" | "gemini" | "cloudflare";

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
        <Badge tone={keyInfo.set ? "published" : "failed"} status>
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

/** Each account's own API keys: stored encrypted on the server, shown as a hint (last 4 characters) only. */
export function KeysPanel({
  notify,
  active,
  metaLimits,
  geminiLimits,
}: Pick<TabProps, "notify" | "refresh" | "active"> & {
  metaLimits?: ReactNode;
  geminiLimits?: ReactNode;
}): JSX.Element {
  const [keys, setKeys]: State<KeyInfo[]> = useState<KeyInfo[]>([]);
  const connections: ReturnType<typeof useApiView<Connection[]>> = useApiView(CONNECTIONS_URL, active, notify);
  const linkable: Partial<Record<KeyGroup, Connection | undefined>> = {
    youtube: connections.data?.find((connection) => connection.provider === "youtube"),
    tiktok: connections.data?.find((connection) => connection.provider === "tiktok"),
    meta: connections.data?.find((connection) => connection.provider === "meta"),
  };
  const [tests, setTests]: State<Record<string, { ok: boolean; message: string } | undefined>> = useState<
    Record<string, { ok: boolean; message: string } | undefined>
  >({});
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const connect: (provider: Provider) => void = (provider: Provider) =>
    void run(
      "c" + provider,
      async () => {
        const result: { url: string } = await api(`${CONNECTIONS_URL}/${provider}/start`, { method: "POST" });
        window.location.assign(result.url);
      },
      (message) => notify(message, "error"),
    );
  const choosePage: (pageId: string) => void = (pageId: string) =>
    void run(
      "page",
      async () => {
        await api(`${CONNECTIONS_URL}/meta/page`, { method: "PUT", json: { pageId } });
        await connections.refetch();
        setKeys(await api<KeyInfo[]>(KEYS_URL));
        setTests({});
      },
      (message) => notify(message, "error"),
    );
  const disconnect: (provider: Provider) => void = (provider: Provider) => {
    if (!confirm(tr(I18N_KEYS.DISCONNECT_THIS_ACCOUNT))) return;
    void run(
      "d" + provider,
      async () => {
        await api(`${CONNECTIONS_URL}/${provider}`, { method: "DELETE" });
        await connections.refetch();
        setKeys(await api<KeyInfo[]>(KEYS_URL));
        notify(tr(I18N_KEYS.DISCONNECTED));
      },
      (message) => notify(message, "error"),
    );
  };
  // Back from a provider's consent page (/?connection=<outcome>#setup): say how it went, then tidy the address.
  useEffect(() => {
    const url: URL = new URL(window.location.href);
    const outcome: string | null = url.searchParams.get("connection");
    if (!outcome) return;
    const message: TranslationKey | undefined = CONNECTION_OUTCOMES[outcome];
    if (message) notify(tr(message), outcome === "linked" ? "ok" : "error");
    url.searchParams.delete("connection");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);
  useEffect(() => {
    if (active)
      api<KeyInfo[]>(KEYS_URL)
        .then(setKeys)
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const saveKey: (name: string, value: string) => Promise<boolean> = async (name: string, value: string) => {
    let saved: boolean = false;
    await run(
      "s" + name,
      async () => {
        setKeys(await api<KeyInfo[]>(`${KEYS_URL}/${encodeURIComponent(name)}`, { method: "PUT", json: { value } }));
        setTests({});
        notify(tr(I18N_KEYS.KEY_SAVED));
        saved = true;
      },
      (message) => notify(message, "error"),
    );
    return saved;
  };
  const removeKey: (name: string) => void = (name: string) => {
    if (!confirm(tr(I18N_KEYS.REMOVE_THIS_KEY))) return;
    void run(
      "r" + name,
      async () => {
        setKeys(await api<KeyInfo[]>(`${KEYS_URL}/${encodeURIComponent(name)}`, { method: "DELETE" }));
        setTests({});
        notify(tr(I18N_KEYS.KEY_REMOVED));
      },
      (message) => notify(message, "error"),
    );
  };
  const test: (group: KeyGroup) => Promise<void> = (group: KeyGroup) =>
    run(
      "t" + group,
      async () => {
        setTests((prev) => ({ ...prev, [group]: undefined }));
        const result: { ok: boolean; message: string } = await api<{ ok: boolean; message: string }>(
          KEY_TEST_URL + group,
          { method: "POST" },
        );
        setTests((prev) => ({ ...prev, [group]: result }));
      },
      (message) => notify(message, "error"),
    );
  const groups: [KeyGroup, string][] = [
    ["meta", tr(I18N_KEYS.META_INSTAGRAM_FACEBOOK)],
    ["youtube", tr(I18N_KEYS.YOUTUBE)],
    ["tiktok", tr(I18N_KEYS.TIKTOK)],
    ["gemini", tr(I18N_KEYS.GOOGLE_GEMINI)],
    ["cloudflare", tr(I18N_KEYS.CLOUDFLARE_WORKERS_AI_IMAGES)],
  ];
  return (
    <Panel id="limits" title={tr(I18N_KEYS.CONNECTIONS_AND_LIMITS)}>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.KEYS_STORED_ENCRYPTED_USED)}</p>
      <div className={classes.col} style={{ gap: 14, marginTop: 12 }}>
        {groups.map(([group, title]) => {
          const testResult: { ok: boolean; message: string } | undefined = tests[group];
          const groupLimits: ReactNode = group === "meta" ? metaLimits : group === "gemini" ? geminiLimits : null;
          const linked: Connection | undefined = linkable[group];
          return (
            <Surface key={group} style={{ padding: 16 }}>
              <div className={classes.col} style={{ gap: 14 }}>
                <div className={classes.row}>
                  <h3 style={{ margin: 0 }}>{title}</h3>
                  <span className={classes.grow} />
                  {testResult && (
                    <span className={joinClasses(classes.small, testResult.ok ? classes.okText : classes.errorText)}>
                      {testResult.ok ? "✓ " : "✕ "}
                      {testResult.message}
                    </span>
                  )}
                  <Button disabled={!!busy} onClick={() => test(group)}>
                    {busy === "t" + group ? tr(I18N_KEYS.TESTING) : tr(I18N_KEYS.TEST)}
                  </Button>
                </div>
                <div className={classes.providerSplit}>
                  {groupLimits && (
                    <div className={joinClasses(classes.limitList, classes.providerLimits)}>{groupLimits}</div>
                  )}
                  <div className={joinClasses(classes.col, classes.providerKeys)}>
                    {linked && (
                      <>
                        <ConnectionRow connection={linked} busy={busy} onConnect={connect} onDisconnect={disconnect} />
                        {linked.account && linked.pages && linked.pages.length > 1 && (
                          <SelectField
                            label={tr(I18N_KEYS.FACEBOOK_PAGE)}
                            value={linked.account.id}
                            disabled={!!busy}
                            onChange={choosePage}
                            options={linked.pages.map((page) => ({ value: page.id, label: page.name }))}
                          />
                        )}
                        {(linked.configured || linked.canRemove) && (
                          <span className={joinClasses(classes.small, classes.muted)}>
                            {tr(
                              group === "meta"
                                ? I18N_KEYS.CONNECTING_FILLS_META_KEYS
                                : I18N_KEYS.PASTE_OWN_YOUTUBE_OAUTH,
                            )}
                          </span>
                        )}
                      </>
                    )}
                    {keys
                      .filter((keyInfo) => keyInfo.group === group)
                      .map((keyInfo) => (
                        <KeyRow
                          key={keyInfo.name}
                          keyInfo={keyInfo}
                          busy={busy}
                          onSave={saveKey}
                          onRemove={removeKey}
                        />
                      ))}
                  </div>
                </div>
              </div>
            </Surface>
          );
        })}
      </div>
    </Panel>
  );
}
