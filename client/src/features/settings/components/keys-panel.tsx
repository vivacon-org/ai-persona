import type { ReactNode, JSX } from "react";
import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, KeyInfo, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useApiView, useBusy } from "@/shared/hooks";
import { Badge, Panel, Button, Surface } from "@/shared/components";

const CONNECTIONS_URL: string = "/api/connections";
const TIKTOK_VERIFY_URL: string = CONNECTIONS_URL + "/tiktok/verify-token";
const TIKTOK_START_URL: string = CONNECTIONS_URL + "/tiktok/start";
const KEYS_URL: string = "/api/keys";
const KEY_TEST_URL: string = KEYS_URL + "/test/";
type Connection = {
  provider: string;
  configured: boolean;
  tokenConfigured: boolean;
  account: { name: string } | null;
};

/** API keys are injected at runtime (.env / wrangler secrets): shown read-only, last 4 characters only. */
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
  const tiktok: Connection | undefined = connections.data?.find((connection) => connection.provider === "tiktok");
  const [tests, setTests]: State<Record<string, { ok: boolean; message: string } | undefined>> = useState<
    Record<string, { ok: boolean; message: string } | undefined>
  >({});
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const connectTikTok: () => Promise<void> = () =>
    run(
      "tiktok",
      async () => {
        if (tiktok?.tokenConfigured) {
          await api(TIKTOK_VERIFY_URL, { method: "POST" });
          await connections.refetch();
          notify(tr(I18N_KEYS.SOCIAL_ACCOUNT_LINKED));
          return;
        }
        const result: { url: string } = await api(TIKTOK_START_URL, { method: "POST" });
        window.location.assign(result.url);
      },
      (message) => notify(message, "error"),
    );
  useEffect(() => {
    if (active)
      api<KeyInfo[]>(KEYS_URL)
        .then(setKeys)
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const test: (group: "meta" | "youtube" | "gemini") => Promise<void> = (group: "meta" | "youtube" | "gemini") =>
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
  const groups: ["meta" | "youtube" | "gemini", string][] = [
    ["meta", tr(I18N_KEYS.META_INSTAGRAM_FACEBOOK)],
    ["youtube", tr(I18N_KEYS.YOUTUBE)],
    ["gemini", tr(I18N_KEYS.GOOGLE_GEMINI)],
  ];
  return (
    <Panel id="limits" title={tr(I18N_KEYS.CONNECTIONS_AND_LIMITS)}>
      <p className={joinClasses(classes.muted, classes.small)}>
        {tr(I18N_KEYS.KEYS_INJECTED_WHEN_SERVER)} <code>~/ai-persona/.env</code>{" "}
        {tr(I18N_KEYS.RESTART_SERVER_CLOUDFLARE_RUN)} <code>wrangler secret put NAME</code>.
      </p>
      <div className={classes.col} style={{ gap: 14, marginTop: 12 }}>
        {groups.map(([group, title]) => {
          const testResult: { ok: boolean; message: string } | undefined = tests[group];
          const groupLimits: ReactNode = group === "meta" ? metaLimits : group === "gemini" ? geminiLimits : null;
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
                    {busy === "t" + group ? "Testing…" : tr(I18N_KEYS.TEST)}
                  </Button>
                </div>
                <div className={classes.providerSplit}>
                  {groupLimits && (
                    <div className={joinClasses(classes.limitList, classes.providerLimits)}>{groupLimits}</div>
                  )}
                  <div className={joinClasses(classes.col, classes.providerKeys)} style={{ gap: 6 }}>
                    {keys
                      .filter((keyInfo) => keyInfo.group === group)
                      .map((keyInfo) => (
                        <div key={keyInfo.name} className={classes.keyRow}>
                          <div className={classes.keyLabel}>
                            <b>{translateExternalText(keyInfo.label)}</b>
                            <Badge tone={keyInfo.set ? "published" : "failed"} status>
                              {keyInfo.set ? tr(I18N_KEYS.SET) : tr(I18N_KEYS.NOT_SET)}
                            </Badge>
                          </div>
                          <div className={classes.keyLabel}>
                            <code className={classes.small}>{keyInfo.name}</code>
                            {keyInfo.hint && (
                              <span className={joinClasses(classes.small, classes.muted)}>{keyInfo.hint}</span>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </Surface>
          );
        })}
        {tiktok && (
          <Surface style={{ padding: 16 }}>
            <div className={classes.row}>
              <h3 style={{ margin: 0 }}>{tr(I18N_KEYS.TIKTOK)}</h3>
              <span className={classes.grow} />
              {tiktok.account?.name}
              {tiktok.tokenConfigured || tiktok.configured ? (
                <Button disabled={!!busy} onClick={connectTikTok}>
                  {tr(
                    tiktok.tokenConfigured
                      ? I18N_KEYS.SOCIAL_VERIFY_TOKEN
                      : tiktok.account
                        ? I18N_KEYS.SOCIAL_RECONNECT
                        : I18N_KEYS.SOCIAL_CONNECT,
                  )}
                </Button>
              ) : (
                <code className={classes.small}>TIKTOK_CLIENT_KEY · TIKTOK_CLIENT_SECRET · TIKTOK_REFRESH_TOKEN</code>
              )}
            </div>
          </Surface>
        )}
      </div>
    </Panel>
  );
}
