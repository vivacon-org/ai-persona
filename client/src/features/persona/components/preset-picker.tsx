import type { JSX } from "react";
import { FilterGroup, type FilterOption } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { StylePreset } from "../types";

/** Chips to pick one style preset, or none. Used in the Persona tab and in Studio. */
export function PresetPicker({
  presets,
  value,
  onChange,
}: {
  presets: readonly StylePreset[];
  value: string | null;
  onChange: (presetId: string | null) => void;
}): JSX.Element {
  const options: FilterOption<string>[] = [
    { value: "", label: tr(I18N_KEYS.NO_PRESET) },
    ...presets.map((preset) => ({
      value: preset.id,
      label: (preset.emoji ? preset.emoji + " " : "") + preset.name,
    })),
  ];
  // A preset removed in the Persona tab while it was chosen here: show "No preset".
  const known: boolean = value !== null && presets.some((preset) => preset.id === value);
  return (
    <FilterGroup
      label={tr(I18N_KEYS.STYLE_PRESET)}
      options={options}
      value={known ? value : ""}
      onChange={(presetId: string) => onChange(presetId || null)}
    />
  );
}
