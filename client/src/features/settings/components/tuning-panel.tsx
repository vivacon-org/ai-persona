import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Panel } from "@/shared/components";

export type Tuning = {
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
};

/** Models, limits and fetch timing. Saved in the database, used at once. Only valid values can be picked. */
export function TuningPanel({ notify, refresh, active }: Pick<TabProps, "notify" | "refresh" | "active">) {
  const [data, setData]: State<{ modelsReadable: boolean; items: Tuning[] } | null> = useState<{
    modelsReadable: boolean;
    items: Tuning[];
  } | null>(null);
  const [draft, setDraft]: State<Record<string, string>> = useState<Record<string, string>>({});
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  useEffect(() => {
    if (active)
      api<{ modelsReadable: boolean; items: Tuning[] }>("/api/settings")
        .then(setData)
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const save: (tuning: Tuning, value: string) => void = (tuning: Tuning, value: string) => {
    if (value === tuning.value) return;
    run(
      tuning.key,
      async () => {
        setData(await api("/api/settings/" + tuning.key, { method: "PUT", json: { value } }));
        setDraft((prev) => ({ ...prev, [tuning.key]: undefined! }));
        refresh();
        notify(tr(I18N_KEYS.VALUE1_SAVED, { value1: translateExternalText(tuning.label) }));
      },
      (message) => {
        setDraft((prev) => ({ ...prev, [tuning.key]: undefined! }));
        notify(message, "error");
      },
    );
  };
  const groups: ["ai" | "trends", string][] = [
    ["ai", tr(I18N_KEYS.AI_MODELS_GEMINI)],
    ["trends", tr(I18N_KEYS.TREND_FETCHING)],
  ];
  return (
    <Panel id="tuning" title={tr(I18N_KEYS.APP_SETTINGS)}>
      <p className="muted small">
        {tr(I18N_KEYS.SAVED_APP_USED_ONCE)} <code>.env</code> {tr(I18N_KEYS.ONLY_HOLDS_SECRETS)}
      </p>
      {data && !data.modelsReadable && <p className="small error-text">{tr(I18N_KEYS.COULD_NOT_READ_GEMINI)}</p>}
      {data &&
        groups.map(([group, title]) => (
          <div key={group} className="key-group">
            <h3>{title}</h3>
            <div className={"tune-grid " + group}>
              {data.items
                .filter((tuning) => tuning.group === group)
                .map((tuning) => (
                  <label key={tuning.key} className="tune">
                    <span className="tune-label">
                      {translateExternalText(tuning.label)}
                      {tuning.value !== tuning.default && (
                        <span className="small muted">
                          {" "}
                          {tr(I18N_KEYS.DEFAULT)}{" "}
                          {tuning.choices?.find((choice) => choice.value === tuning.default)?.label ??
                            (tuning.default || "none")}
                        </span>
                      )}
                    </span>
                    {tuning.kind === "number" ? (
                      <input
                        type="number"
                        min={tuning.min}
                        max={tuning.max}
                        step={1}
                        disabled={busy === tuning.key}
                        value={draft[tuning.key] ?? tuning.value}
                        onChange={(event) => setDraft((prev) => ({ ...prev, [tuning.key]: event.target.value }))}
                        onBlur={(event) => save(tuning, event.target.value)}
                        onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
                      />
                    ) : (
                      <select
                        value={tuning.value}
                        disabled={busy === tuning.key || (tuning.kind === "model" && !data.modelsReadable)}
                        onChange={(event) => save(tuning, event.target.value)}
                      >
                        {tuning.choices!.map((choice) => (
                          <option key={choice.value} value={choice.value}>
                            {translateExternalText(choice.label)}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="small muted">{translateExternalText(tuning.help)}</span>
                  </label>
                ))}
            </div>
          </div>
        ))}
    </Panel>
  );
}
