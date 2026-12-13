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
    if (active) api<{ modelsReadable: boolean; items: Tuning[] }>("/api/settings").then(setData).catch((error) => notify(error.message, "error"));
  }, [active]);
  const save = (tuning: Tuning, value: string) => {
    if (value === tuning.value) return;
    run(tuning.key, async () => {
      setData(await api("/api/settings/" + tuning.key, { method: "PUT", json: { value } }));
      setDraft((prev) => ({ ...prev, [tuning.key]: undefined! }));
      refresh();
      notify(`${tuning.label}: saved`);
    }, (message) => {
      setDraft((prev) => ({ ...prev, [tuning.key]: undefined! }));
      notify(message, "error");
    });
  };
  const groups: ["ai" | "trends", string][] = [["ai", "AI models (Gemini)"], ["trends", "Trend fetching"]];
  return (
    <Panel id="tuning" title="App settings">
      <p className="muted small">Saved in the app and used at once. <code>.env</code> only holds secrets.</p>
      {data && !data.modelsReadable && <p className="small error-text">Could not read Gemini's model list (check GEMINI_API_KEY), so models cannot be changed right now.</p>}
      {data && groups.map(([group, title]) => (
        <div key={group} className="key-group">
          <h3>{title}</h3>
          <div className={"tune-grid " + group}>
            {data.items.filter((tuning) => tuning.group === group).map((tuning) => (
              <label key={tuning.key} className="tune">
                <span className="tune-label">{tuning.label}{tuning.value !== tuning.default && <span className="small muted"> · default {tuning.choices?.find((choice) => choice.value === tuning.default)?.label ?? (tuning.default || "none")}</span>}</span>
                {tuning.kind === "number" ? (
                  <input type="number" min={tuning.min} max={tuning.max} step={1} disabled={busy === tuning.key} value={draft[tuning.key] ?? tuning.value}
                    onChange={(event) => setDraft((prev) => ({ ...prev, [tuning.key]: event.target.value }))}
                    onBlur={(event) => save(tuning, event.target.value)} onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()} />
                ) : (
                  <select value={tuning.value} disabled={busy === tuning.key || (tuning.kind === "model" && !data.modelsReadable)} onChange={(event) => save(tuning, event.target.value)}>
                    {tuning.choices!.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                  </select>
                )}
                <span className="small muted">{tuning.help}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </Panel>
  );
}
