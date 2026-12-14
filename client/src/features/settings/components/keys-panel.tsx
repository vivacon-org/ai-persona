import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, KeyInfo, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Panel } from "@/shared/components";

/** API keys are injected at runtime (.env / wrangler secrets): shown read-only, last 4 characters only. */
export function KeysPanel({ notify, active }: Pick<TabProps, "notify" | "refresh" | "active">) {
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
  const test: (group: "meta" | "gemini" | "antigravity") => Promise<void> = (
    group: "meta" | "gemini" | "antigravity",
  ) =>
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
  const allGroups: ["meta" | "gemini" | "antigravity", string][] = [
    ["meta", tr(I18N_KEYS.META_INSTAGRAM_FACEBOOK)],
    ["gemini", tr(I18N_KEYS.GOOGLE_GEMINI)],
    ["antigravity", tr(I18N_KEYS.ANTIGRAVITY_WATERMARK_REMOVAL)],
  ];
  const groups: ["meta" | "gemini" | "antigravity", string][] = allGroups.filter(
    ([group]) => group !== "antigravity" || keys.some((keyInfo) => keyInfo.group === "antigravity"),
  );
  return (
    <Panel id="keys" title={tr(I18N_KEYS.API_KEYS)}>
      <p className="muted small">
        {tr(I18N_KEYS.KEYS_INJECTED_WHEN_SERVER)} <code>~/ai-persona/.env</code>{" "}
        {tr(I18N_KEYS.RESTART_SERVER_CLOUDFLARE_RUN)} <code>wrangler secret put NAME</code>.
      </p>
      {groups.map(([group, title]) => {
        const testResult: { ok: boolean; message: string } | undefined = tests[group];
        return (
          <div key={group} className="key-group">
            <div className="row">
              <h3>{title}</h3>
              <span className="grow" />
              {testResult && (
                <span className={"small " + (testResult.ok ? "ok-text" : "error-text")}>
                  {testResult.ok ? "✓ " : "✕ "}
                  {testResult.message}
                </span>
              )}
              <button disabled={!!busy} onClick={() => test(group)}>
                {busy === "t" + group ? "Testing…" : tr(I18N_KEYS.TEST)}
              </button>
            </div>
            {keys
              .filter((keyInfo) => keyInfo.group === group)
              .map((keyInfo) => (
                <div key={keyInfo.name} className="key-row">
                  <div className="key-label">
                    <b>{translateExternalText(keyInfo.label)}</b>
                    <span className={"badge status-label " + (keyInfo.set ? "published" : "failed")}>
                      {keyInfo.set ? tr(I18N_KEYS.SET) : tr(I18N_KEYS.NOT_SET)}
                    </span>
                  </div>
                  <div className="key-label">
                    <code className="small">{keyInfo.name}</code>
                    {keyInfo.hint && <span className="small muted">{keyInfo.hint}</span>}
                  </div>
                </div>
              ))}
          </div>
        );
      })}
    </Panel>
  );
}
