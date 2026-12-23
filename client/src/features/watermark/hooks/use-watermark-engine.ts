import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "@/shared/api";
import type { TabProps } from "@/shared/types";
import type { WatermarkEngineStatus, WatermarkModel } from "@/features/watermark/types";
import { errorMessage } from "@/shared/utils";

export function defaultWatermarkModel(models: WatermarkModel[]): WatermarkModel | undefined {
  return models.find((model) => model.default) ?? models[0];
}

/** Whether General watermark removal can run (Gemini API key set), and the chosen Gemini model. */
export type WatermarkEngineState = {
  engine: WatermarkEngineStatus | null;
  models: WatermarkModel[];
  modelId: string;
  setModelId: Dispatch<SetStateAction<string>>;
  loadEngine: (manual?: boolean) => Promise<void>;
};

export function useWatermarkEngine(active: boolean, notify: TabProps["notify"]): WatermarkEngineState {
  const [engine, setEngine] = useState<WatermarkEngineStatus | null>(null);
  const [modelId, setModelId] = useState("");

  const loadEngine: (manual?: boolean) => Promise<void> = useCallback(
    async (manual = false) => {
      try {
        setEngine(await api<WatermarkEngineStatus>("/api/watermark/engine"));
      } catch (error) {
        if (manual) notify(errorMessage(error), "error");
      }
    },
    [notify],
  );

  useEffect(() => {
    if (active) void loadEngine();
  }, [active, loadEngine]);

  const models: WatermarkModel[] = engine?.models ?? [];
  useEffect(() => {
    if (!models.length) return;
    setModelId((current) =>
      models.some((model) => model.id === current) ? current : (defaultWatermarkModel(models)?.id ?? ""),
    );
  }, [models]);

  return { engine, models, modelId, setModelId, loadEngine };
}
