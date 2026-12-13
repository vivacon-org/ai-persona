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
    if (active) api<KeyInfo[]>("/api/keys").then(setKeys).catch((e) => notify(e.message, "error"));
  }, [active]);
  const test = (group: "meta" | "gemini" | "antigravity") =>
    run("t" + group, async () => {
      setTests((t) => ({ ...t, [group]: undefined }));
      const r = await api<{ ok: boolean; message: string }>("/api/keys/test/" + group, { method: "POST" });
      setTests((t) => ({ ...t, [group]: r }));
    }, (m) => notify(m, "error"));
  const allGroups: ["meta" | "gemini" | "antigravity", string][] = [
    ["meta", "Meta (Instagram + Facebook)"],
    ["gemini", "Google Gemini"],
    ["antigravity", "Antigravity (Watermark removal)"],
  ];
  const groups = allGroups.filter(([g]) => g !== "antigravity" || keys.some((k) => k.group === "antigravity"));
  return (
    <Panel id="keys" title="API keys">
      <p className="muted small">
        Keys are injected when the server starts, never saved in the database. To change one: on the Mac edit <code>~/ai-persona/.env</code> and restart the server;
        on Cloudflare run <code>wrangler secret put NAME</code>.
      </p>
      {groups.map(([g, title]) => {
        const t = tests[g];
        return (
          <div key={g} className="key-group">
            <div className="row">
              <h3>{title}</h3>
              <span className="grow" />
              {t && <span className={"small " + (t.ok ? "ok-text" : "error-text")}>{t.ok ? "✓ " : "✕ "}{t.message}</span>}
              <button disabled={!!busy} onClick={() => test(g)}>{busy === "t" + g ? "Testing…" : "Test"}</button>
            </div>
            {keys.filter((k) => k.group === g).map((k) => (
              <div key={k.name} className="key-row">
                <div className="key-label"><b>{k.label}</b><span className={"badge status-label " + (k.set ? "published" : "failed")}>{k.set ? "set" : "not set"}</span></div>
                <div className="key-label"><code className="small">{k.name}</code>{k.hint && <span className="small muted">{k.hint}</span>}</div>
              </div>
            ))}
          </div>
        );
      })}
    </Panel>
  );
}
