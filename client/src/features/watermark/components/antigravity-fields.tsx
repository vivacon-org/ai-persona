import { SelectField } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { AntigravityModel } from "@/features/watermark/types";
import type { JSX } from "react";

export function AntigravityFields({
  models,
  modelId,
  onModelChange,
  efforts,
  effort,
  onEffortChange,
  running,
  loaded,
}: {
  models: AntigravityModel[];
  modelId: string;
  onModelChange: (id: string) => void;
  efforts: string[];
  effort: string;
  onEffortChange: (effort: string) => void;
  running: boolean;
  loaded: boolean;
}): JSX.Element {
  return (
    <>
      <SelectField
        label={tr(I18N_KEYS.ANTIGRAVITY_MODEL)}
        value={modelId}
        disabled={running || !models.length}
        onChange={onModelChange}
        options={
          models.length
            ? models.map((model) => ({ value: model.id, label: model.name }))
            : [
                {
                  value: "",
                  label: tr(loaded ? I18N_KEYS.NO_ANTIGRAVITY_MODELS_AVAILABLE : I18N_KEYS.LOADING_ANTIGRAVITY_MODELS),
                },
              ]
        }
      />
      {efforts.length > 0 && (
        <SelectField
          label={tr(I18N_KEYS.REASONING_EFFORT)}
          value={effort}
          disabled={running}
          onChange={onEffortChange}
          options={efforts.map((value) => ({
            value,
            label: value === "xhigh" ? tr(I18N_KEYS.EXTRA_UPPERCASE) : value.toUpperCase(),
          }))}
        />
      )}
    </>
  );
}
