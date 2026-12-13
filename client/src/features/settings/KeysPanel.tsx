import { useEffect, useState } from "react";
import { api, type KeyInfo } from "@/shared/api/api";
import { useBusy, Panel } from "@/shared/components/components";
import type { TabProps } from "@/shared/types/tab";

/** API keys are injected at runtime (.env / wrangler secrets): shown read-only, last 4 characters only. */
export function KeysPanel({ notify, active }: Pick<TabProps, "notify" | "refresh" | "active">) {
  const [keys, setKeys] = useState<KeyInfo[]>([]);
  const [tests, setTests] = useState<Record<string, { ok: boolean; message: string } | undefined>>({});
  const [busy, run] = useBusy();
  useEffect(() => {
    if (active) api<KeyInfo[]>("/api/keys").then(setKeys).catch((error) => notify(error.message, "error"));
  }, [active]);
  const test = (group: "meta" | "gemini" | "antigravity") =>
    run("t" + group, async () => {
      setTests((prev) => ({ ...prev, [group]: undefined }));
      const result = await api<{ ok: boolean; message: string }>("/api/keys/test/" + group, { method: "POST" });
      setTests((prev) => ({ ...prev, [group]: result }));
    }, (message) => notify(message, "error"));
  const allGroups: ["meta" | "gemini" | "antigravity", string][] = [
    ["meta", "Meta (Instagram + Facebook)"],
    ["gemini", "Google Gemini"],
    ["antigravity", "Antigravity (Watermark removal)"],
  ];
  const groups = allGroups.filter(([group]) => group !== "antigravity" || keys.some((keyInfo) => keyInfo.group === "antigravity"));
  return (
    <Panel id="keys" title="API keys">
      <p className="muted small">
        Keys are injected when the server starts, never saved in the database. To change one: on the Mac edit <code>~/ai-persona/.env</code> and restart the server;
        on Cloudflare run <code>wrangler secret put NAME</code>.
      </p>
      {groups.map(([group, title]) => {
        const testResult = tests[group];
        return (
          <div key={group} className="key-group">
            <div className="row">
              <h3>{title}</h3>
              <span className="grow" />
              {testResult && <span className={"small " + (testResult.ok ? "ok-text" : "error-text")}>{testResult.ok ? "✓ " : "✕ "}{testResult.message}</span>}
              <button disabled={!!busy} onClick={() => test(group)}>{busy === "t" + group ? "Testing…" : "Test"}</button>
            </div>
            {keys.filter((keyInfo) => keyInfo.group === group).map((keyInfo) => (
              <div key={keyInfo.name} className="key-row">
                <div className="key-label"><b>{keyInfo.label}</b><span className={"badge status-label " + (keyInfo.set ? "published" : "failed")}>{keyInfo.set ? "set" : "not set"}</span></div>
                <div className="key-label"><code className="small">{keyInfo.name}</code>{keyInfo.hint && <span className="small muted">{keyInfo.hint}</span>}</div>
              </div>
            ))}
          </div>
        );
      })}
    </Panel>
  );
}
