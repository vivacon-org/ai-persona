import type { ReactNode, JSX } from "react";
import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Panel, NativeSelect } from "@/shared/components";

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
export function TuningPanel({
  notify,
  refresh,
  active,
  children,
}: Pick<TabProps, "notify" | "refresh" | "active"> & { children?: ReactNode }): JSX.Element {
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
      {children}
      <p className={joinClasses(classes.muted, classes.small)}>
        {tr(I18N_KEYS.SAVED_APP_USED_ONCE)} <code>.env</code> {tr(I18N_KEYS.ONLY_HOLDS_SECRETS)}
      </p>
      {data && !data.modelsReadable && (
        <p className={joinClasses(classes.small, classes.errorText)}>{tr(I18N_KEYS.COULD_NOT_READ_GEMINI)}</p>
      )}
      {data &&
        groups.map(([group, title]) => (
          <div key={group} className={classes.keyGroup}>
            <h3>{title}</h3>
            <div className={joinClasses(classes.tuneGrid, classes[group])}>
              {data.items
                .filter((tuning) => tuning.group === group)
                .map((tuning) => (
                  <label key={tuning.key} className={classes.tune}>
                    <span className={classes.tuneLabel}>
                      {translateExternalText(tuning.label)}
                      {tuning.value !== tuning.default && (
                        <span className={joinClasses(classes.small, classes.muted)}>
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
                      <NativeSelect
                        value={tuning.value}
                        disabled={busy === tuning.key || (tuning.kind === "model" && !data.modelsReadable)}
                        onChange={(value) => save(tuning, value)}
                        options={(tuning.choices ?? []).map((choice) => ({
                          value: choice.value,
                          label: translateExternalText(choice.label),
                        }))}
                      />
                    )}
                    <span className={joinClasses(classes.small, classes.muted)}>
                      {translateExternalText(tuning.help)}
                    </span>
                  </label>
                ))}
            </div>
          </div>
        ))}
    </Panel>
  );
}
