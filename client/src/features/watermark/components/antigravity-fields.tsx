import { I18N_KEYS, tr } from "@/shared/i18n";
import { useId } from "react";
import type { AntigravityModel } from "../types";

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
}) {
  const modelField: string = useId();
  const effortField: string = useId();
  return (
    <>
      <div>
        <label htmlFor={modelField}>{tr(I18N_KEYS.ANTIGRAVITY_MODEL)}</label>
        <select
          id={modelField}
          value={modelId}
          disabled={running || !models.length}
          onChange={(event) => onModelChange(event.target.value)}
        >
          {models.length ? (
            models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))
          ) : (
            <option value="">
              {loaded ? tr(I18N_KEYS.NO_ANTIGRAVITY_MODELS_AVAILABLE) : tr(I18N_KEYS.LOADING_ANTIGRAVITY_MODELS)}
            </option>
          )}
        </select>
      </div>
      {efforts.length > 0 && (
        <div>
          <label htmlFor={effortField}>{tr(I18N_KEYS.REASONING_EFFORT)}</label>
          <select
            id={effortField}
            value={effort}
            disabled={running}
            onChange={(event) => onEffortChange(event.target.value)}
          >
            {efforts.map((value) => (
              <option key={value} value={value}>
                {value === "xhigh" ? tr(I18N_KEYS.EXTRA_UPPERCASE) : value.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}
