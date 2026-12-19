import type { ReactNode } from "react";
import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, KeyInfo, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Badge, Panel, Button, Surface } from "@/shared/components";

/** API keys are injected at runtime (.env / wrangler secrets): shown read-only, last 4 characters only. */
export function KeysPanel({
  notify,
  active,
  metaLimits,
  geminiLimits,
}: Pick<TabProps, "notify" | "refresh" | "active"> & {
  metaLimits?: ReactNode;
  geminiLimits?: ReactNode;
}) {
  const [keys, setKeys]: State<KeyInfo[]> = useState<KeyInfo[]>([]);
  const [tests, setTests]: State<Record<string, { ok: boolean; message: string } | undefined>> = useState<
    Record<string, { ok: boolean; message: string } | undefined>
  >({});
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  useEffect(() => {
    if (active)
      api<KeyInfo[]>("/api/keys")
        .then(setKeys)
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const test: (group: "meta" | "gemini") => Promise<void> = (group: "meta" | "gemini") =>
    run(
      "t" + group,
      async () => {
        setTests((prev) => ({ ...prev, [group]: undefined }));
        const result: { ok: boolean; message: string } = await api<{ ok: boolean; message: string }>(
          "/api/keys/test/" + group,
          { method: "POST" },
        );
        setTests((prev) => ({ ...prev, [group]: result }));
      },
      (message) => notify(message, "error"),
    );
  const groups: ["meta" | "gemini", string][] = [
    ["meta", tr(I18N_KEYS.META_INSTAGRAM_FACEBOOK)],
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
          const groupLimits: ReactNode = group === "meta" ? metaLimits : geminiLimits;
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
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: 20,
                    alignItems: "start",
                  }}
                >
                  {groupLimits && <div className={classes.limitList}>{groupLimits}</div>}
                  <div className={classes.col} style={{ gap: 6 }}>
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
      </div>
    </Panel>
  );
}
