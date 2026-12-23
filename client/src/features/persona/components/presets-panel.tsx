import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Notify, State } from "@/shared/types";
import { useState, type JSX } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { InfiniteList, Button, Card, Panel } from "@/shared/components";
import type { PersonaLibrary, PresetDraft, StylePreset } from "../types";

const EMPTY: PresetDraft = { name: "", emoji: "", mood: "", wardrobe: "", setting: "", camera: "" };

/** Reusable styles ("Cozy", "Action"…). Studio offers them when a prompt is written and when an image is generated. */
export function PresetsPanel({
  library,
  notify,
  reload,
}: {
  library: PersonaLibrary | undefined;
  notify: Notify;
  reload: () => Promise<void>;
}): JSX.Element {
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  // id null: a new preset
  const [editing, setEditing]: State<{ id: string | null; draft: PresetDraft } | null> = useState<{
    id: string | null;
    draft: PresetDraft;
  } | null>(null);
  const onError: (message: string) => void = (message: string) => notify(message, "error");
  const presets: StylePreset[] = library?.presets ?? [];
  const maxPresets: number = library?.limits.presets ?? 30;
  const fields: readonly (readonly [keyof PresetDraft, string, string])[] = [
    ["mood", tr(I18N_KEYS.MOOD), tr(I18N_KEYS.E_G_SOFT_WARM)],
    ["wardrobe", tr(I18N_KEYS.WARDROBE), tr(I18N_KEYS.E_G_OVERSIZED_KNITWEAR)],
    ["setting", tr(I18N_KEYS.SETTING), tr(I18N_KEYS.E_G_HOME_SOFA)],
    ["camera", tr(I18N_KEYS.LIGHT_AND_CAMERA), tr(I18N_KEYS.E_G_WARM_LAMP)],
  ];
  const set: (key: keyof PresetDraft, value: string) => void = (key: keyof PresetDraft, value: string) =>
    setEditing((current) => (current ? { ...current, draft: { ...current.draft, [key]: value } } : current));
  const save: () => Promise<void> = () =>
    run(
      "save",
      async () => {
        if (!editing) return;
        await api<StylePreset>(editing.id ? `/api/persona/presets/${editing.id}` : "/api/persona/presets", {
          method: editing.id ? "PUT" : "POST",
          json: editing.draft,
        });
        await reload();
        notify(tr(I18N_KEYS.PRESET_VALUE1_SAVED, { value1: editing.draft.name.trim() }));
        setEditing(null);
      },
      onError,
    );
  const remove: (preset: StylePreset) => void = (preset: StylePreset) => {
    if (!confirm(tr(I18N_KEYS.REMOVE_THE_PRESET_VALUE1, { value1: preset.name }))) return;
    void run(
      "remove:" + preset.id,
      async () => {
        await api(`/api/persona/presets/${preset.id}`, { method: "DELETE" });
        if (editing?.id === preset.id) setEditing(null);
        await reload();
      },
      onError,
    );
  };

  return (
    <Panel
      id="persona-presets"
      title={tr(I18N_KEYS.STYLE_PRESETS)}
      keepExtra
      extra={
        <Button
          disabled={!!busy || !!editing || presets.length >= maxPresets}
          onClick={() => setEditing({ id: null, draft: EMPTY })}
        >
          {tr(I18N_KEYS.NEW_PRESET)}
        </Button>
      }
    >
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.PRESET_LOOK_FEEL_REUSE)}</p>
      {editing && (
        <form
          className={classes.personaPresetForm}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className={classes.personaFormWide}>
            {tr(I18N_KEYS.NAME)}
            <span className={classes.personaPresetName}>
              <input
                value={editing.draft.emoji}
                maxLength={8}
                aria-label={tr(I18N_KEYS.EMOJI)}
                placeholder="✨"
                onChange={(event) => set("emoji", event.target.value)}
              />
              <input
                autoFocus
                required
                value={editing.draft.name}
                maxLength={40}
                placeholder={tr(I18N_KEYS.E_G_COZY_JOYFUL)}
                onChange={(event) => set("name", event.target.value)}
              />
            </span>
          </label>
          {fields.map(([key, label, placeholder]) => (
            <label key={key}>
              {label}
              <textarea
                rows={2}
                maxLength={400}
                value={editing.draft[key]}
                placeholder={placeholder}
                onChange={(event) => set(key, event.target.value)}
              />
            </label>
          ))}
          <div className={joinClasses(classes.row, classes.personaFormWide)}>
            <span className={classes.grow} />
            <Button disabled={!!busy} onClick={() => setEditing(null)}>
              {tr(I18N_KEYS.CANCEL)}
            </Button>
            <Button type="submit" variant="primary" disabled={!!busy || !editing.draft.name.trim()}>
              {busy === "save" ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.SAVE)}
            </Button>
          </div>
        </form>
      )}
      <InfiniteList items={presets} className={joinClasses(classes.grid, classes.personaPresetGrid)}>
        {(preset) => (
          <Card
            key={preset.id}
            className={joinClasses(classes.personaPresetCard, editing?.id === preset.id ? classes.personaEditing : "")}
          >
            <h3 title={preset.name}>
              {preset.emoji ? preset.emoji + " " : ""}
              {preset.name}
            </h3>
            <dl>
              {fields.map(([key, label]) =>
                preset[key] ? (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{preset[key]}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <div className={classes.row}>
              <Button
                disabled={!!busy}
                onClick={() =>
                  setEditing({
                    id: preset.id,
                    draft: {
                      name: preset.name,
                      emoji: preset.emoji,
                      mood: preset.mood,
                      wardrobe: preset.wardrobe,
                      setting: preset.setting,
                      camera: preset.camera,
                    },
                  })
                }
              >
                {tr(I18N_KEYS.EDIT)}
              </Button>
              <span className={classes.grow} />
              <Button variant="danger-quiet" disabled={!!busy} onClick={() => remove(preset)}>
                {tr(I18N_KEYS.REMOVE)}
              </Button>
            </div>
          </Card>
        )}
      </InfiniteList>
    </Panel>
  );
}
