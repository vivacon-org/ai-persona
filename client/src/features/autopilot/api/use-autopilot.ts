import type { AutopilotView } from "@/features/autopilot/types";
import { withZone } from "@/features/autopilot/utils/browser-zone";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { UseQueryResult } from "@tanstack/react-query";

/** While a post is being made the page looks again by itself; a picture takes seconds, a clip minutes. */
const LOOK_AGAIN_MS: number = 4000;

/** Also between two steps, when nothing works on it for a moment. One with an error waits for an hour or a click. */
const isWorking = ({ runs }: AutopilotView): boolean =>
  runs.some((run) => run.working || (run.status === "preparing" && !run.error));

export function useAutopilot(active: boolean, notify: Notify): UseQueryResult<AutopilotView, Error> {
  return useApiView<AutopilotView>(withZone("/api/autopilot"), active, notify, {
    refetchInterval: ({ state }) => (state.data && isWorking(state.data) ? LOOK_AGAIN_MS : false),
  });
}
