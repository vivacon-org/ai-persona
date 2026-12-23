import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api, request } from "@/shared/api";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import type { StudioWatermarkProps } from "@/shared/types/studio-watermark";
import { errorMessage } from "@/shared/utils";
import { decideScript, POLL_MS, readActivity, WATERMARK_ENDPOINTS } from "@/features/watermark/api/watermark-activity";
import type {
  WatermarkEngineStatus,
  WatermarkItemView,
  WatermarkMode,
  WatermarkModel,
  WatermarkScriptDecision,
  WatermarkStatusView,
} from "@/features/watermark/types";
import {
  CUSTOM_WATERMARK_SCRIPTS,
  findCustomWatermarkScript,
  type CustomWatermarkScript,
} from "@/features/watermark/utils/custom-scripts";
import { defaultWatermarkModel } from "./use-watermark-engine";

type Job = { mode: WatermarkMode; id: string };
type Activity = {
  item: WatermarkItemView;
  logs: string[];
  next: number;
  more: boolean;
  script: CustomWatermarkScript | undefined;
};
type Action = "start" | "accept" | "decide" | "stop";

function restoreJob(key: string): Job | null {
  const [mode, id] = (sessionStorage.getItem(key) ?? "").split(":");
  return (mode === "custom" || mode === "general") && id ? { mode, id } : null;
}

async function options(mode: WatermarkMode): Promise<{ scriptId: string } | { model: string }> {
  if (mode === "custom") return { scriptId: CUSTOM_WATERMARK_SCRIPTS[0]!.id };
  const engine: WatermarkEngineStatus = await request(`${WATERMARK_ENDPOINTS.general}/engine`);
  const model: WatermarkModel | undefined = defaultWatermarkModel(engine.models);
  if (!engine.available || !model) throw new Error(engine.blocked || tr(I18N_KEYS.API_KEY_REQUIRED));
  return { model: model.id };
}

function processing(item: WatermarkItemView): boolean {
  return item.status === "queued" || item.status === "running";
}

type StudioWatermarkState = {
  endpoint: string;
  job: Job | null;
  busy: Action | null;
  item: WatermarkItemView | undefined;
  logs: string[];
  script: CustomWatermarkScript | undefined;
  running: boolean;
  failure: string;
  activity: UseQueryResult<Activity, Error>;
  start: (mode: WatermarkMode) => Promise<void>;
  decide: (id: string, decision: WatermarkScriptDecision) => Promise<void>;
  stop: () => Promise<void>;
  accept: () => Promise<void>;
};

export function useStudioWatermark({ file, resultId, notify, onAccepted }: StudioWatermarkProps): StudioWatermarkState {
  const key: string = "studio-watermark:" + file;
  const [job, setJob]: State<Job | null> = useState<Job | null>(() => restoreJob(key));
  const [busy, setBusy]: State<Action | null> = useState<Action | null>(null);
  const [failure, setFailure]: State<string> = useState("");
  const endpoint: string = WATERMARK_ENDPOINTS[job?.mode ?? "general"];
  const path: string = "/studio/" + encodeURIComponent(resultId);
  const activity: UseQueryResult<Activity, Error> = useQuery<Activity>({
    queryKey: ["studio-watermark", endpoint, job?.id, file],
    enabled: !!job,
    retry: false,
    queryFn: async ({ client, queryKey, signal }) => {
      if (!job) throw new Error(tr(I18N_KEYS.MEDIA_UNAVAILABLE));
      const previous: Activity | undefined = client.getQueryData<Activity>(queryKey);
      const status: WatermarkStatusView = await readActivity(endpoint, job.id, previous?.next ?? 0, signal);
      const item: WatermarkItemView | undefined = status.items.find((entry) => entry.id === job.id);
      if (!item || status.logsItemId !== job.id) throw new Error(tr(I18N_KEYS.MEDIA_UNAVAILABLE));
      const reset: boolean = status.logOffset < (previous?.next ?? 0);
      return {
        item,
        script: findCustomWatermarkScript(item.scriptId ?? "", status.scripts),
        logs: reset ? [] : [...(previous?.logs ?? []), ...status.logs],
        next: reset ? 0 : status.logNext,
        more: reset || status.logMore,
      };
    },
    refetchInterval: ({ state }) => {
      if (state.error || !state.data) return false;
      return state.data.more ? 100 : processing(state.data.item) ? POLL_MS : false;
    },
  });

  async function run(action: Action, work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setFailure("");
    setBusy(action);
    try {
      await work();
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const item: WatermarkItemView | undefined = activity.data?.item;
  return {
    endpoint,
    job,
    busy,
    item,
    logs: activity.data?.logs ?? [],
    script: activity.data?.script,
    running: !!item && processing(item),
    failure,
    activity,
    start: (mode: WatermarkMode) =>
      run("start", async () => {
        const { itemId }: { itemId: string } = await api(`${WATERMARK_ENDPOINTS[mode]}${path}/start`, {
          json: { file, ...(await options(mode)) },
        });
        setJob({ mode, id: itemId });
        sessionStorage.setItem(key, mode + ":" + itemId);
      }),
    decide: (id: string, decision: WatermarkScriptDecision) =>
      run("decide", async () => {
        await decideScript(endpoint, id, decision);
        await activity.refetch();
      }),
    stop: () =>
      run("stop", async () => {
        if (!job) return;
        await api(`${endpoint}/items/${encodeURIComponent(job.id)}/stop`, { method: "POST" });
        await activity.refetch();
      }),
    accept: () =>
      run("accept", async () => {
        if (!job || !item?.result || item.status !== "completed") return;
        await api(`${endpoint}${path}/accept/${encodeURIComponent(job.id)}`, { json: { file } });
        sessionStorage.removeItem(key);
        await onAccepted();
        notify(tr(I18N_KEYS.CLEAN_MEDIA_ACCEPTED));
      }),
  };
}
