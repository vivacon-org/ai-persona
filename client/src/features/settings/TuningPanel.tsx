import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useBusy, Panel } from "@/shared/components/components";
import type { TabProps } from "@/shared/types/tab";

export interface Tuning {
  key: string;
  label: string;
  group: "ai" | "trends";
  help: string;
  kind: "model" | "choice" | "number";
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  value: string;
  default: string;
}

/** Models, limits and fetch timing. Saved in the database, used at once. Only valid values can be picked. */
export function TuningPanel({ notify, refresh, active }: Pick<TabProps, "notify" | "refresh" | "active">) {
  const [data, setData] = useState<{ modelsReadable: boolean; items: Tuning[] } | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, run] = useBusy();
  useEffect(() => {
    if (active) api<{ modelsReadable: boolean; items: Tuning[] }>("/api/settings").then(setData).catch((e) => notify(e.message, "error"));
  }, [active]);
  const save = (t: Tuning, value: string) => {
    if (value === t.value) return;
    run(t.key, async () => {
      setData(await api("/api/settings/" + t.key, { method: "PUT", json: { value } }));
      setDraft((d) => ({ ...d, [t.key]: undefined! }));
      refresh();
      notify(`${t.label}: saved`);
    }, (m) => {
      setDraft((d) => ({ ...d, [t.key]: undefined! }));
      notify(m, "error");
    });
  };
  const groups: ["ai" | "trends", string][] = [["ai", "AI models (Gemini)"], ["trends", "Trend fetching"]];
  return (
    <Panel id="tuning" title="App settings">
      <p className="muted small">Saved in the app and used at once. <code>.env</code> only holds secrets.</p>
      {data && !data.modelsReadable && <p className="small error-text">Could not read Gemini's model list (check GEMINI_API_KEY), so models cannot be changed right now.</p>}
      {data && groups.map(([g, title]) => (
        <div key={g} className="key-group">
          <h3>{title}</h3>
          <div className={"tune-grid " + g}>
            {data.items.filter((t) => t.group === g).map((t) => (
              <label key={t.key} className="tune">
                <span className="tune-label">{t.label}{t.value !== t.default && <span className="small muted"> · default {t.choices?.find((c) => c.value === t.default)?.label ?? (t.default || "none")}</span>}</span>
                {t.kind === "number" ? (
                  <input type="number" min={t.min} max={t.max} step={1} disabled={busy === t.key} value={draft[t.key] ?? t.value}
                    onChange={(e) => setDraft((d) => ({ ...d, [t.key]: e.target.value }))}
                    onBlur={(e) => save(t, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
                ) : (
                  <select value={t.value} disabled={busy === t.key || (t.kind === "model" && !data.modelsReadable)} onChange={(e) => save(t, e.target.value)}>
                    {t.choices!.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                )}
                <span className="small muted">{t.help}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </Panel>
  );
}
